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
enum { kTerminated = 77, kMostCalls = 512, kMostEnds = 64, kPages = 1024 };

static struct Machine *m;
/// What the caller may know of a stop. It reads these as numbers, in this order.
static struct {
  double at;       // the address of the instruction it stopped at
  double from;     // that of the instruction before it
  double fault;    // the address that cannot be used
  double call;     // the number of the system call
  double sleep;    // how many milliseconds it asks to wait
  double count;    // the instructions that ran
  double flagless; // an instruction that asked for the flags of floating point's exceptions, or 0
  int trap;        // Blink's reason
  int signal;      // Linux's
  int write;       // whether the fault is that of a write
  int status;      // the program's exit status
} stop;

/// The system calls that are answered here.
static bool calls[kMostCalls];
/// The addresses after each section of code, the lowest first.
static u64 ends[kMostEnds];

/// By page, how many bytes the last write to each address had.
static struct Written {
  u64 page;
  u8 *sizes;
} written[kPages];
static struct Written *last;
static int pages;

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

static bool note(u64 at, u64 size, int element) {
  while (size) {
    u64 page = at >> 12;
    if (!last || last->page != page) {
      unsigned i = page * 0x9E3779B1u % kPages;
      while (written[i].sizes && written[i].page != page) i = (i + 1) % kPages;
      if (!written[i].sizes) {
        if (pages == kPages - 1 || !(written[i].sizes = (u8 *)calloc(1, 4096))) return false;
        written[i].page = page;
        ++pages;
      }
      last = written + i;
    }
    unsigned offset = at & 4095, n = size < 4096 - offset ? size : 4096 - offset;
    for (unsigned k = 0; k < n; k += element) last->sizes[offset + k] = element;
    at += n;
    size -= n;
  }
  return true;
}

static void noteWrite(u64 rde, int op) {
  u64 size = m->writesize;
  bool wide = IsVex(rde) && Ymm(rde);
  if (op == 0x22E || op == 0x22F || op == 0x28E) {
    // Only what the mask selects, each part by itself.
    int part = op == 0x22F || (op == 0x28E && Rexw(rde)) ? 8 : 4;
    u64 at = ComputeAddress(m, rde, m->xedd->op.disp, m->xedd->op.uimm0);
    int mask = Vreg(rde);
    for (int i = 0; i < (wide ? 32 : 16); i += part)
      if ((i < 16 ? m->xmm[mask] + i : m->ymmh[mask] + i - 16)[part - 1] & 0x80) note(at + i, part, part);
    m->writesize = 0;
    return;
  }
  if (wide && size == 16 && op != 0x319 && op != 0x339 && op != 0x31D) {
    // Blink writes these in two halves, the lower one first.
    note(m->writeaddr - 16, 32, 32);
    m->writesize = 0;
    return;
  }
  note(m->writeaddr, size, size <= 32 && !(size & (size - 1)) ? size : 1);
  m->writesize = 0;
}

/// A string instruction that repeats and writes: where it began, and the size of a part.
static struct {
  u64 di, cx, mask;
  int part;
} string;

static void beforeString(u64 rde) {
  string.mask = Eamode(rde) == XED_MODE_LONG ? ~(u64)0 : 0xFFFFFFFF;
  string.di = Get64(m->di) & string.mask;
  string.cx = Get64(m->cx) & string.mask;
  string.part = 1 << RegLog2(rde);
}

/// It has ended, or stopped in the middle.
static void noteString(void) {
  u64 parts = string.cx - (Get64(m->cx) & string.mask);
  if (parts)
    note(GetFlag(m->flags, FLAGS_DF) ? string.di - (parts - 1) * string.part : string.di, parts * string.part,
         string.part);
  string.part = 0;
  m->writesize = 0;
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
  static const short single[] = {0x82, 0x8F, 0x9D, 0xA4, 0xA5, 0xAA, 0xAB, 0xC6, 0xC7, 0xD6, 0xFA, 0xFB, 0x101, 0x102, 0x103, 0x108, 0x109,
                                 0x12A, 0x12B, 0x12C, 0x12D, 0x1AE, 0x1C4, 0x1C5, 0x1C7};
  for (unsigned i = 0; i < sizeof single / sizeof *single; ++i) looked[single[i]] = true;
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
    case 0x9D: case 0xA4: case 0xA5: case 0xAA: case 0xAB: return kRuns;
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

/// Whether the system call that comes next must not run now, and why.
static enum End beforeCall(void) {
  u64 call = Get64(m->ax);
  u8 time[16];
  stop.call = (double)(i64)call;
  if (call >= kMostCalls || !calls[call]) return kCall;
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

/// What the processor does at a system call beside the call.
static void afterCall(void) {
  Put64(m->cx, m->ip);
  Put64(m->r11, ExportFlags(m->flags) & 0xFFFFFF);
}

/// Loads /program. Its code ends at `first` and at the others after it.
EMSCRIPTEN_KEEPALIVE void load(int argc, char *args, char *answered, int answers, double *after, int n) {
  char *argv[256] = {0}, *vars[] = {0};
  for (int i = 0; i < argc && i < 255; ++i, args += strlen(args) + 1) argv[i] = args;
  for (int i = 0; i < answers; ++i) calls[i] = answered[i];
  for (int i = 0; i < kMostEnds; ++i) ends[i] = i < n ? (u64)after[i] : ~(u64)0;
  // The program's addresses are no pointers of WebAssembly's.
  FLAG_nolinear = true;
  // What `cpuid` says there is; the MMX instructions are refused.
  DisableFeature("mmx");
  look();
  InitMap();
  InitBus();
  g_machine = m = NewMachine(NewSystem(XED_MACHINE_MODE_LONG), 0);
  m->system->trapexit = true;
  LoadProgram(m, "/program", "/program", argv, vars, 0);
  for (int i = 0; i < 3; ++i) AddStdFd(&m->system->fds, i);
  m->writesize = 0;
}

EMSCRIPTEN_KEEPALIVE void *stopped(void) {
  return &stop;
}

/// Ends the wait of `kSleep`: the call did its work.
EMSCRIPTEN_KEEPALIVE void slept(void) {
  LoadInstruction(m, m->ip);
  m->ip += Oplength(m->xedd->op.rde);
  Put64(m->ax, 0);
  afterCall();
  ++stop.count;
}

/// Runs `n` instructions, or fewer if the program stops.
EMSCRIPTEN_KEEPALIVE int go(int n) {
  static int left;
  static u64 at, from;
  int rc;
  left = n;
  if ((rc = sigsetjmp(m->onhalt, 0))) {
    stop.count += n - left;
    n = left;
    if (string.part) noteString();
    m->writesize = 0;
    stop.from = from;
    if (m->system->exited) {
      stop.status = m->system->exitcode & 255;
      ++stop.count;
      stop.at = at;
      return kExit;
    }
    stop.trap = m->trapno;
    if (rc == kTerminated) {
      m->insyscall = false;
      stop.at = at;
      stop.fault = m->faultaddr;
      stop.write = m->faultwrite;
      return kFault;
    }
    // The program has a handler for the signal, and goes on there.
  }
  m->canhalt = true;
  while (left > 0) {
    u64 ip = m->ip;
    if (ip >= ends[0]) {
      for (int i = 0; i < kMostEnds; ++i)
        if (ip == ends[i]) {
          stop.count += n - left;
          stop.at = at;
          return kPastEnd;
        }
    }
    from = at;
    at = ip;
    LoadInstruction(m, ip);
    u64 rde = m->xedd->op.rde;
    int op = Mopcode(rde);
    if (op == 0x105) {
      enum End why = beforeCall();
      if (why != kSlice) {
        stop.count += n - left;
        stop.at = at;
        return why;
      }
      execute(rde);
      if (!m->restored) afterCall();
    } else {
      bool special = op >= 0x300 || looked[op];
      if (special || locked(rde)) {
        int why = locked(rde) && !lockable(rde, op) ? kMachineUndefinedInstruction
                  : special                          ? refused(rde, op)
                                                     : kRuns;
        if (why == kUsesMmx) {
          stop.count += n - left;
          stop.at = at;
          return kMmx;
        }
        if (why) HaltMachine(m, why);
        if (Rep(rde) && op <= 0xAB && op >= 0xA4) beforeString(rde);
      }
      execute(rde);
      if (string.part) noteString();
      // The flag that stops a program after every instruction, for debuggers.
      if (special && op == 0x9D && GetFlag(m->flags, FLAGS_TF)) HaltMachine(m, 1);
      if (special && (op == 0x1AE || op == 0x1C7)) {
        // Blink leaves these to its host: how to round, whether tiny numbers are 0, whether an
        // exception stops the program, and which exceptions there were.
        if ((m->mxcsr & 0xFFC0) != 0x1F80) {
          stop.count += n - left;
          stop.at = at;
          return kControl;
        }
        if (!stop.flagless && (ModrmReg(rde) == 3 || ModrmReg(rde) == 0 || ModrmReg(rde) == 4) && !IsModrmRegister(rde))
          stop.flagless = at;
      }
    }
    --left;
    if (m->writesize) noteWrite(rde, op);
    if (m->attention) CheckForSignals(m);
  }
  stop.count += n;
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

/// The `n`th page the program wrote to, as its address; -1 for none. `sizes` is its map.
EMSCRIPTEN_KEEPALIVE double page(int i) {
  return written[i].sizes ? (double)(written[i].page << 12) : -1;
}
EMSCRIPTEN_KEEPALIVE u8 *sizes(int i) {
  return written[i].sizes;
}
/// The memory of the page at `at`; null if the program has none there.
EMSCRIPTEN_KEEPALIVE u8 *peek(double at) {
  return LookupAddress(m, (i64)at);
}
