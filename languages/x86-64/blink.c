// How the x86-64 packages drive Blink, the x86-64 Linux emulator: one program an instance, a slice
// at a time, so that the worker hears its host between two. Every instruction is Blink's to run.
// This file stops before a system call that cannot be answered here, or must wait; keeps where the
// program wrote; and stops where WebAssembly cannot do what Blink asks of its host.
//
// The caller is machine.ts, which says what the results mean.
#include <emscripten.h>
#include <fcntl.h>
#include <setjmp.h>
#include <signal.h>
#include <stdlib.h>
#include <string.h>
#include <sys/stat.h>
#include <time.h>
#include "blink/biosrom.h"
#include "blink/bus.h"
#include "blink/cpuid.h"
#include "blink/endian.h"
#include "blink/flag.h"
#include "blink/flags.h"
#include "blink/fpu.h"
#include "blink/linux.h"
#include "blink/loader.h"
#include "blink/machine.h"
#include "blink/map.h"
#include "blink/modrm.h"
#include "blink/rde.h"
#include "blink/syscall.h"
#include "blink/x86.h"
#include "blink/x87.h"

/// Why a slice is over. machine.ts has the same list.
enum End { kSlice, kExit, kFault, kInput, kSleep, kCall, kPastEnd, kControl, kMmx };
enum { kTerminated = 77, kMostCalls = 512, kMostEnds = 64, kPages = 1024, kPlaces = 4 * kPages };

static struct Machine *m;
/// What the caller may know of a stop. It reads these as numbers, in this order.
static struct {
  double at;       // the address of the instruction it stopped at
  double from;     // that of the instruction before it
  u64 fault;       // the address that cannot be used
  double call;     // the number of the system call
  double sleep;    // how many milliseconds it asks to wait
  double count;    // the instructions that ran
  double flagless; // an instruction that asked for the flags of floating point's exceptions, or 0
  double unkept;   // 1 if the program wrote to more pages than are kept here
  int trap;        // Blink's reason
  int signal;      // Linux's
  int access;      // what the address was for: 0 to read, 1 to write, 2 it is not aligned
  int status;      // the program's exit status
} stop;
/// The instruction that runs, the one before it, and how many ran.
static u64 at, from, count;
/// `rsp` before that instruction.
static u64 sp;

/// The system calls that are answered here.
static bool calls[kMostCalls];
/// The addresses after each section of code, the lowest first, and then 0.
static u64 ends[kMostEnds];

/// By page, how many bytes the last write to each address had; the first page written comes first.
static struct Written {
  u64 page;
  u8 *sizes;
} written[kPages];
static struct Written *last;
static int pages;
/// Where a page is in `written`, plus 1, by a hash of its address.
static u16 places[kPlaces];

EM_JS(int, waits, (int fd), {
  const stream = FS.getStream(fd);
  return stream && stream.tty && Module["terminal"].waits() ? 1 : 0;
});

/// Blink's way to end a program by a signal.
void TerminateSignal(struct Machine *machine, int signal, int code) {
  stop.signal = signal;
  siglongjmp(machine->onhalt, kTerminated);
}

/// Only a machine of 16 bits has a BIOS, and there is none here: Blink's own is left out.
void LoadBios(struct Machine *machine, const char *path) {
  abort();
}

/// The map of a page, or null if there is no room for another.
static u8 *sizesOf(u64 page) {
  if (last && last->page == page) return last->sizes;
  unsigned i = page * 0x9E3779B1u % kPlaces;
  while (places[i] && written[places[i] - 1].page != page) i = (i + 1) % kPlaces;
  if (!places[i]) {
    if (pages == kPages || !(written[pages].sizes = (u8 *)calloc(1, 4096))) {
      stop.unkept = 1;
      return NULL;
    }
    written[pages].page = page;
    places[i] = ++pages;
  }
  last = written + places[i] - 1;
  return last->sizes;
}

/// The last writes, for who looks after each instruction. None has more than these.
enum { kLatest = 8 };
static struct { double address, size, element; } latest[kLatest + 1];
static unsigned noted;

static void note(u64 address, u64 size, int element) {
  latest[noted % kLatest].address = address;
  latest[noted % kLatest].size = size;
  latest[noted++ % kLatest].element = element;
  while (size) {
    unsigned offset = address & 4095, n = size < 4096 - offset ? size : 4096 - offset;
    u8 *sizes = sizesOf(address >> 12);
    if (sizes)
      for (unsigned k = 0; k < n; k += element) sizes[offset + k] = element;
    address += n;
    size -= n;
  }
}

static void noteWrite(u64 rde, int op) {
  u64 size = m->writesize;
  bool wide = IsVex(rde) && Ymm(rde);
  if (op == 0x22E || op == 0x22F || op == 0x28E) {
    // Only what the mask selects, each part by itself.
    int part = op == 0x22F || (op == 0x28E && Rexw(rde)) ? 8 : 4;
    u64 to = ComputeAddress(m, rde, m->xedd->op.disp, m->xedd->op.uimm0);
    int mask = Vreg(rde);
    for (int i = 0; i < (wide ? 32 : 16); i += part)
      if ((i < 16 ? m->xmm[mask] + i : m->ymmh[mask] + i - 16)[part - 1] & 0x80) note(to + i, part, part);
    m->writesize = 0;
    return;
  }
  if (op == 0xC8 && !Osz(rde)) {
    // `enter` pushes `rbp`, and as many frames as its level says.
    int level = m->xedd->bytes[Oplength(rde) - 1] & 31;
    note(Get64(m->bp) - 8 * level, 8 * (level + 1), 8);
    m->writesize = 0;
    return;
  }
  if (wide && size == 16 && op != 0x319 && op != 0x339 && op != 0x31D) {
    // Blink writes these in two halves, the lower one first.
    note(m->writeaddr - 16, 32, 32);
    m->writesize = 0;
    return;
  }
  note(m->writeaddr, size, size == 10 || (size <= 32 && !(size & (size - 1))) ? size : 1);
  m->writesize = 0;
}

/// A string instruction that repeats. At most `kParts` of it run at once and the rest as the next
/// ones, as a processor does that is interrupted: a large one must not hold the worker.
enum { kParts = 4096 };
static struct {
  bool runs, writes, compares;
  u64 di, cx, mask;
  u64 now;  // the parts that run now
  int size; // of a part
} string;

static bool isString(int op) {
  return op >= 0xA4 && op <= 0xAF && op != 0xA8 && op != 0xA9;
}

static void beforeString(u64 rde, int op) {
  string.runs = true;
  string.writes = op == 0xA4 || op == 0xA5 || op == 0xAA || op == 0xAB;
  string.compares = op == 0xA6 || op == 0xA7 || op == 0xAE || op == 0xAF;
  string.mask = Eamode(rde) == XED_MODE_LONG ? ~(u64)0 : 0xFFFFFFFF;
  string.di = Get64(m->di) & string.mask;
  string.cx = Get64(m->cx);
  string.now = string.cx & string.mask;
  string.size = 1 << RegLog2(rde);
  if (string.now > kParts) Put64(m->cx, string.now = kParts);
}

/// It has ended, or stopped in the middle by a fault. How many parts ran.
static u64 afterString(void) {
  u64 done = string.now - (Get64(m->cx) & string.mask);
  Put64(m->cx, done || !string.now ? (string.cx & string.mask) - done : string.cx);
  if (done && string.writes)
    note(GetFlag(m->flags, FLAGS_DF) ? string.di - (done - 1) * string.size : string.di, done * string.size,
         string.size);
  string.runs = false;
  m->writesize = 0;
  return done;
}

/// The vectors that an AVX instruction with memory changes on its way, as they were before it: Blink
/// runs one of 32 bytes as two of 16.
static struct {
  bool kept;
  int to, with;
  u8 low[2][16], high[2][16];
} vectors;

static void keepVectors(u64 rde) {
  vectors.kept = true;
  vectors.to = RexrReg(rde);
  vectors.with = Vreg(rde);
  memcpy(vectors.low[0], m->xmm[vectors.to], 16);
  memcpy(vectors.high[0], m->ymmh[vectors.to], 16);
  memcpy(vectors.low[1], m->xmm[vectors.with], 16);
  memcpy(vectors.high[1], m->ymmh[vectors.with], 16);
}

/// Blink calls it at a fault, before the program ends or its handler gets the registers: as they were
/// before the instruction, but for the parts of a string instruction that ran. So the instruction can
/// run again when the handler returns.
void RestoreRegisters(void) {
  if (string.runs) afterString();
  Put64(m->sp, sp);
  if (vectors.kept) {
    memcpy(m->xmm[vectors.to], vectors.low[0], 16);
    memcpy(m->ymmh[vectors.to], vectors.high[0], 16);
    memcpy(m->xmm[vectors.with], vectors.low[1], 16);
    memcpy(m->ymmh[vectors.with], vectors.high[1], 16);
    vectors.kept = false;
  }
  // What it would have written over the end of a page.
  m->stashaddr = 0;
}

/// Whether a string instruction of which `done` parts ran goes on.
static bool goesOn(u64 rde, u64 done) {
  if (done < string.now || !(Get64(m->cx) & string.mask)) return false;
  return !string.compares || GetFlag(m->flags, FLAGS_ZF) == (Rep(rde) == 3);
}

/// Runs the instruction that Blink has decoded, as its own loop does.
static void execute(u64 rde) {
  m->oplen = Oplength(rde);
  m->ip += m->oplen;
  GetOpForRde(rde)(m, rde, m->xedd->op.disp, m->xedd->op.uimm0);
  if (m->stashaddr) CommitStash(m);
  m->oplen = 0;
}

/// The opcodes that `refused` looks at; those after 0x2FF all have three bytes.
static bool looked[0x300];

static void look(void) {
  static const short single[] = {0x82, 0x8F, 0x9D, 0xC6, 0xC7, 0xD6, 0xFA, 0xFB, 0x101, 0x102, 0x103, 0x108, 0x109,
                                 0x12A, 0x12B, 0x12C, 0x12D, 0x1AE, 0x1C4, 0x1C5, 0x1C7};
  for (unsigned i = 0; i < sizeof single / sizeof *single; ++i) looked[single[i]] = true;
  for (int op = 0xA4; op <= 0xAF; ++op) looked[op] = isString(op);
  for (int op = 0x160; op <= 0x17F; ++op) looked[op] = op != 0x177;
  for (int op = 0x1D1; op <= 0x1FE; ++op) looked[op] = true;
  for (int op = 0x200; op <= 0x21E; ++op) looked[op] = op <= 0x20B || op >= 0x21C;
}

/// Whether an instruction has the prefix `lock`: Blink's own macro says no in a build without threads.
static bool locked(u64 rde) {
  return rde >> 31 & 1;
}

/// Whether an instruction with the prefix `lock` may have it.
static bool lockable(u64 rde, int op) {
  int reg = ModrmReg(rde);
  if (IsModrmRegister(rde)) return false;
  if (op < 0x40) return (op & 7) < 2 && op < 0x38;
  switch (op) {
    case 0x80: case 0x81: case 0x83: return reg != 7;
    case 0x86: case 0x87: return true;
    case 0xF6: case 0xF7: return reg == 2 || reg == 3;
    case 0xFE: case 0xFF: return reg < 2;
    case 0x1AB: case 0x1B3: case 0x1BB: case 0x1B0: case 0x1B1: case 0x1C0: case 0x1C1: return true;
    case 0x1BA: return reg > 4;
    case 0x1C7: return reg == 1;
    default: return false;
  }
}

/// Why an instruction must not run that Blink would run: as another one, whose opcode is the same
/// (0x7F and lower: Blink's reason of a fault); or on the registers mm0 to mm7, which Blink keeps in
/// xmm0 to xmm7, so what a program has in those would be lost.
enum { kRuns = 0, kUsesMmx = 0x80 };
static int refused(u64 rde, int op) {
  int reg = ModrmReg(rde), rep = Rep(rde);
  bool mem = !IsModrmRegister(rde), plain = !Osz(rde) && !rep;
  switch (op) {
    case 0x82: case 0xD6: case 0x102: case 0x103: return kMachineUndefinedInstruction;
    case 0x9D: case 0xA4: case 0xA5: case 0xA6: case 0xA7: case 0xAA: case 0xAB: case 0xAC: case 0xAD: case 0xAE:
    case 0xAF: return kRuns;
    case 0x8F: case 0xC6: case 0xC7: return reg ? kMachineUndefinedInstruction : kRuns;
    case 0xFA: case 0xFB: case 0x108: case 0x109: return kMachineProtectionFault;
    case 0x101: return !mem && reg == 7 && !ModrmRm(rde) ? kMachineProtectionFault : kRuns;
    case 0x12B: return rep ? kMachineUndefinedInstruction : kRuns;
    case 0x1AE:
      return (rep == 3 && reg >= 4) || (reg == 6 && !plain) || (mem && reg != 2 && reg != 3 && reg != 7)
                 ? kMachineUndefinedInstruction
                 : kRuns;
    case 0x1C7: return rep == 3 && reg == 6 ? kMachineUndefinedInstruction : kRuns;
    case 0x12A: case 0x12C: case 0x12D: return rep || IsVex(rde) ? kRuns : kUsesMmx;
    case 0x1D6: return rep ? kUsesMmx : kRuns;
    case 0x178: case 0x179: return kRuns;
    case 0x3F0: return IsVex(rde) ? kRuns : kMachineUndefinedInstruction;
    default:
      if (op >= 0x300 && op != 0x30F) return kRuns;
      return plain && !IsVex(rde) ? kUsesMmx : kRuns;
  }
}

/// The error of Linux for a call that Blink takes and Linux does not, or 0.
static int errorOf(u32 call) {
  struct stat file;
  switch (call) {
    case 0: case 1: case 17: case 18: // read, write, pread64, pwrite64
      if ((i64)Get64(m->dx) >= 0) return 0;
      return GetOflags(m, Get64(m->di)) == -1 ? EBADF_LINUX : EFAULT_LINUX;
    case 9: // mmap
      if (Get64(m->r9) & 4095) return EINVAL_LINUX;
      if (Get64(m->r10) & MAP_ANONYMOUS_LINUX) return 0;
      if (GetOflags(m, Get64(m->r8)) == -1) return EBADF_LINUX;
      return fstat(Get64(m->r8), &file) || !S_ISREG(file.st_mode) ? ENODEV_LINUX : 0;
    case 228: case 229: // clock_gettime, clock_getres
      if (call == 229 && !Get64(m->si)) return 0;
      return IsValidMemory(m, Get64(m->si), 16, PROT_WRITE) ? 0 : EFAULT_LINUX;
    case 318: // getrandom
      return Get64(m->dx) & ~(u64)7 || (Get64(m->dx) & 6) == 6 ? EINVAL_LINUX : 0;
    default: return 0;
  }
}

/// Whether the system call that comes next must not run now, and why.
static enum End beforeCall(u32 call) {
  u8 time[16];
  // Linux looks at 32 bits of the number.
  stop.call = (double)(i32)call;
  if (call >= kMostCalls || !calls[call]) return kCall;
  // Neither would a file get what is written to memory shared with it (MAP_SHARED), nor the memory
  // what is written to the file.
  if (call == 9 && Get64(m->r10) & 1 && !(Get64(m->r10) & MAP_ANONYMOUS_LINUX) && !errorOf(call)) return kCall;
  if ((call == 0 || call == 19) && waits(Get64(m->di))) return kInput;
  // Blink would hold the worker while it sleeps.
  if (call == 35 || call == 230) {
    bool absolute = call == 230 && Get64(m->si) == 1;
    if (CopyFromUserRead(m, time, Get64(call == 35 ? m->di : m->dx), 16) == -1) return kSlice;
    i64 seconds = Read64(time), nanos = Read64(time + 8);
    if (seconds < 0 || nanos < 0 || nanos > 999999999) return kSlice;
    stop.sleep = seconds * 1e3 + nanos / 1e6;
    if (absolute) {
      struct timespec now;
      clock_gettime(Get64(m->di) == 0 ? CLOCK_REALTIME : CLOCK_MONOTONIC, &now);
      stop.sleep -= now.tv_sec * 1e3 + now.tv_nsec / 1e6;
    }
    return kSleep;
  }
  return kSlice;
}

/// `readv` and `preadv` fill several places, and Blink says none.
static void noteParts(void) {
  u8 part[16];
  u64 at = Get64(m->si), left = Get64(m->ax);
  if ((i64)left < 0) return;
  for (u64 parts = Get64(m->dx); left && parts; --parts, at += 16) {
    if (CopyFromUserRead(m, part, at, 16) == -1) return;
    u64 size = Read64(part + 8) < left ? Read64(part + 8) : left;
    note(Read64(part), size, 1);
    left -= size;
  }
}

/// What the processor does at a system call beside the call.
static void afterCall(void) {
  Put64(m->cx, m->ip);
  Put64(m->r11, ExportFlags(m->flags) & 0xFFFFFF);
}

/// Loads /program. Its code ends at the addresses `after`.
EMSCRIPTEN_KEEPALIVE void load(int argc, char *args, char *answered, int answers, double *after, int n) {
  char **argv = (char **)calloc(argc + 1, sizeof *argv), *vars[] = {0};
  for (int i = 0; i < argc; ++i, args += strlen(args) + 1) argv[i] = args;
  for (int i = 0; i < answers; ++i) calls[i] = answered[i];
  for (int i = 0; i < kMostEnds; ++i) ends[i] = i < n ? (u64)after[i] : 0;
  // The program's addresses are no pointers of WebAssembly's.
  FLAG_nolinear = true;
  // What `cpuid` must not say there is: `refused` has these instructions.
  DisableFeature("mmx");
  DisableFeature("fxsave");
  DisableFeature("xsave");
  look();
  InitMap();
  InitBus();
  g_machine = m = NewMachine(NewSystem(XED_MACHINE_MODE_LONG), 0);
  m->system->trapexit = true;
  LoadProgram(m, "/program", "/program", argv, vars, 0);
  for (int i = 0; i < 3; ++i) AddStdFd(&m->system->fds, i);
  // Linux starts a program with every flag of a result at 0; Blink keeps PF as a byte whose bits it counts.
  m->flags = SetFlag(m->flags, FLAGS_PF, 0);
  m->writesize = 0;
  free(argv);
}

EMSCRIPTEN_KEEPALIVE void *stopped(void) {
  stop.at = at;
  stop.from = from;
  stop.count = count;
  return &stop;
}

/// Ends the wait of `kSleep`: the call did its work.
EMSCRIPTEN_KEEPALIVE void slept(void) {
  LoadInstruction(m, m->ip);
  m->ip += Oplength(m->xedd->op.rde);
  Put64(m->ax, 0);
  afterCall();
  ++count;
}

/// Runs `n` instructions, or fewer if the program stops, or one or a system call is more work.
EMSCRIPTEN_KEEPALIVE int go(int n) {
  static int left;
  int rc;
  left = n;
  if ((rc = sigsetjmp(m->onhalt, 0))) {
    m->writesize = 0;
    if (m->system->exited) {
      stop.status = m->system->exitcode & 255;
      ++count;
      return kExit;
    }
    stop.trap = m->trapno;
    if (rc == kTerminated) {
      m->insyscall = false;
      stop.fault = m->faultaddr;
      stop.access = m->segvcode ? m->faultwrite : 2;
      return kFault;
    }
    // The program has a handler for the signal, and goes on there.
  }
  m->canhalt = true;
  while (left > 0) {
    u64 ip = m->ip;
    if (ip >= ends[0]) {
      for (int i = 0; i < kMostEnds; ++i)
        if (ip == ends[i]) return kPastEnd;
    }
    from = at;
    at = ip;
    sp = Get64(m->sp);
    // Set by an address that is not found, and not by one that is not aligned.
    m->segvcode = 0;
    LoadInstruction(m, ip);
    u64 rde = m->xedd->op.rde;
    int op = Mopcode(rde);
    if (op == 0x105) {
      enum End why = beforeCall(Get32(m->ax));
      if (why != kSlice) return why;
      int error = errorOf(Get32(m->ax));
      if (error) {
        m->ip += Oplength(rde);
        Put64(m->ax, -(i64)error);
        afterCall();
      } else {
        u32 call = Get32(m->ax);
        execute(rde);
        if (call == 19 || call == 295) noteParts();
        if (call == 0 || call == 17) {
          // What `read` and `pread64` give is bytes, also where they are as many as a number has.
          note(m->writeaddr, m->writesize, 1);
          m->writesize = 0;
        }
        if (!m->restored) afterCall();
      }
      // It may have been long: the caller looks at the clock.
      left = 1;
    } else {
      bool special = op >= 0x300 || looked[op];
      if (special || locked(rde)) {
        int why = locked(rde) && !lockable(rde, op) ? kMachineUndefinedInstruction
                  : special                          ? refused(rde, op)
                                                     : kRuns;
        if (why == kUsesMmx) return kMmx;
        if (why) HaltMachine(m, why);
        if (Rep(rde) && isString(op)) beforeString(rde, op);
      }
      if (op >= 0x100 && IsVex(rde) && !IsModrmRegister(rde)) keepVectors(rde);
      execute(rde);
      vectors.kept = false;
      if (string.runs) {
        u64 done = afterString();
        left -= done / (string.writes ? 16 : 1);
        if (goesOn(rde, done)) {
          m->ip = ip;
          at = from;
          continue;
        }
      }
      // The flag that stops a program after every instruction, for debuggers.
      if (special && op == 0x9D && GetFlag(m->flags, FLAGS_TF)) HaltMachine(m, 1);
      if (special && (op == 0x1AE || op == 0x1C7)) {
        // Blink leaves these to its host: how to round, whether tiny numbers are 0, whether an
        // exception stops the program, and which exceptions there were.
        if ((m->mxcsr & 0xFFC0) != 0x1F80) return kControl;
        if (!stop.flagless && (ModrmReg(rde) == 3 || ModrmReg(rde) == 0 || ModrmReg(rde) == 4) && !IsModrmRegister(rde))
          stop.flagless = at;
      }
    }
    --left;
    ++count;
    if (m->writesize) noteWrite(rde, op);
    if (m->attention) CheckForSignals(m);
  }
  return kSlice;
}

/// The registers: 16 general ones, the address, the flags; xmm, the upper halves of ymm; then
/// those of the old floating-point unit, 16 bytes each, from the top of its stack, and which are used.
EMSCRIPTEN_KEEPALIVE void *registers(void) {
  static struct {
    u8 general[16][8];
    u64 ip, flags;
    u8 xmm[16][16], ymmh[16][16];
    u8 st[8][16];
    u32 used, mxcsr;
  } all;
  memcpy(all.general, m->weg, sizeof all.general);
  all.ip = m->ip;
  // What it keeps beside the flags is Blink's own.
  all.flags = ExportFlags(m->flags) & 0xFFFFFF;
  memcpy(all.xmm, m->xmm, sizeof all.xmm);
  memcpy(all.ymmh, m->ymmh, sizeof all.ymmh);
  all.used = 0;
  for (int i = 0; i < 8; ++i) {
    X87Store(all.st[i], *FpuSt(m, i));
    if (FpuGetTag(m, i) != 3) all.used |= 1u << i;
  }
  all.mxcsr = m->mxcsr;
  return &all;
}

/// The `i`th page the program wrote to, as its address; -1 after the last. `sizes` is its map.
EMSCRIPTEN_KEEPALIVE double page(int i) {
  return i < pages ? (double)(written[i].page << 12) : -1;
}
EMSCRIPTEN_KEEPALIVE u8 *sizes(int i) {
  return written[i].sizes;
}
/// The writes since the last call; one of size 0 ends them.
EMSCRIPTEN_KEEPALIVE void *stored(void) {
  latest[noted < kLatest ? noted : kLatest].size = 0;
  noted = 0;
  return latest;
}
/// The memory of the page at `at`; null if the program has none there.
EMSCRIPTEN_KEEPALIVE u8 *peek(double at) {
  return LookupAddress(m, (i64)at);
}
