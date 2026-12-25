/**
 * What hover and completion say of an instruction, a register or a word of the
 * assembler, in this package's own words. An instruction has its result first,
 * as Intel and NASM write it; `help` turns the operands around for AT&T's order
 * and takes its names apart (`addq`, `movzbl`).
 *
 * `a`, `b` and `c` are operands: registers, one of them a place in memory
 * instead, the last one often a number. `n` is a number. A text with `F` ends
 * with the flags it sets.
 */
import type { Syntax } from "./program.ts";

export interface Help {
  form: string;
  summary: string;
}

/** After `cmp a, b`, when a condition holds; and what it asks of the flags. */
const CONDITIONS: [names: string, when: string][] = [
  ["e z", "a = b (ZF = 1)"],
  ["ne nz", "a ≠ b (ZF = 0)"],
  ["l nge", "a < b, as numbers with a sign (SF ≠ OF)"],
  ["le ng", "a ≤ b, as numbers with a sign (ZF = 1 or SF ≠ OF)"],
  ["g nle", "a > b, as numbers with a sign (ZF = 0 and SF = OF)"],
  ["ge nl", "a ≥ b, as numbers with a sign (SF = OF)"],
  ["b nae c", "a < b, as numbers without a sign (CF = 1)"],
  ["be na", "a ≤ b, as numbers without a sign (CF = 1 or ZF = 1)"],
  ["a nbe", "a > b, as numbers without a sign (CF = 0 and ZF = 0)"],
  ["ae nb nc", "a ≥ b, as numbers without a sign (CF = 0)"],
  ["s", "the result is negative (SF = 1)"],
  ["ns", "the result is not negative (SF = 0)"],
  ["o", "the result with a sign did not fit (OF = 1)"],
  ["no", "the result with a sign did fit (OF = 0)"],
  [
    "p pe",
    "the low byte of the result has an even number of ones, or floating point had no order (PF = 1)",
  ],
  [
    "np po",
    "the low byte of the result has an odd number of ones, or floating point had an order (PF = 0)",
  ],
];

const RESULT = "Sets CF, OF, SF, ZF, PF and AF by the result.";
const LOGIC = "Sets SF, ZF and PF by the result, and CF and OF to 0.";
const SHIFTED = "CF gets the last bit moved out; SF, ZF and PF are set by the result.";
const LETTERS: Record<string, string> = { b: "1 byte", w: "2 bytes", d: "4 bytes", q: "8 bytes" };

/** The address that the help of `lea` shows, in both syntaxes. */
const ADDRESS = { intel: "[rdi + rsi*4 + 8]", att: "8(%rdi,%rsi,4)" };

/** `name operands: what it does`, one a line. */
const TABLE = `
mov a, b: a = b. One of the two may be in memory, not both. A 32-bit register as \`a\` sets the upper half of the 64-bit one to 0.
movabs a, n: a = n, a number or an address of 64 bits.
movzx a, b: a = b, which is smaller; the upper bits of a become 0.
movsx a, b: a = b, which is smaller; the upper bits of a become b's sign.
movsxd a, b: a = b, from 32 bits to 64; the upper half becomes b's sign.
movbe a, b: a = b with its bytes in the other order. One of the two is in memory.
lea a, [b]: a = the address \`b\`, which is computed and not read: \`${ADDRESS.intel}\` is arithmetic too. Sets no flags.
xchg a, b: a and b change places. With memory it is one step for all processors.
push a: rsp = rsp - 8, then stores the 8 bytes of a at rsp.
pop a: Loads 8 bytes from rsp into a, then rsp = rsp + 8.
bswap a: The bytes of a in the other order.
xlatb: al = the byte at rbx + al.
cbw: ax = al, with its sign.
cwde: eax = ax, with its sign.
cdqe: rax = eax, with its sign.
cwd: dx:ax = ax: dx gets the sign of ax, as \`idiv\` wants it.
cdq: edx:eax = eax: edx gets the sign of eax, as \`idiv\` wants it.
cqo: rdx:rax = rax: rdx gets the sign of rax, as \`idiv\` wants it.
xadd a, b: Puts a + b into a, and the old a into b. ${RESULT}
cmpxchg a, b: If rax (its part of that size) = a, then a = b and ZF = 1; else rax = a and ZF = 0.
cmpxchg8b [a]: If edx:eax = the 8 bytes at a, stores ecx:ebx there and ZF = 1; else loads them into edx:eax and ZF = 0.
cmpxchg16b [a]: If rdx:rax = the 16 bytes at a, stores rcx:rbx there and ZF = 1; else loads them into rdx:rax and ZF = 0.
lock: Before an instruction that changes memory: it is one step for all processors.
add a, b: a = a + b. ${RESULT}
sub a, b: a = a - b. ${RESULT}
adc a, b: a = a + b + CF, for numbers longer than a register. ${RESULT}
sbb a, b: a = a - b - CF, for numbers longer than a register. ${RESULT}
adcx a, b: a = a + b + CF; sets only CF.
adox a, b: a = a + b + OF; sets only OF.
inc a: a = a + 1. Sets the flags as \`add\` does, without CF.
dec a: a = a - 1. Sets the flags as \`sub\` does, without CF.
neg a: a = -a. CF = 1 if a was not 0.
cmp a, b: Computes a - b for the flags alone; a conditional jump follows.
mul a: rdx:rax = rax * a, without a sign (edx:eax for 32 bits, dx:ax for 16, ax for 8). CF and OF say whether the upper half is used.
imul a, b: a = a * b, with a sign, the low half. Also \`imul a, b, n\`: a = b * n. Alone, \`imul a\` gives rdx:rax as \`mul\` does. CF and OF say whether it did not fit.
mulx a, b, c: a:b = rdx * c, without a sign: a gets the upper half. Sets no flags.
div a: rax = rdx:rax / a and rdx = the rest, without a sign (edx:eax for 32 bits). Set rdx to 0 before. A quotient that does not fit, or a = 0, stops the program.
idiv a: rax = rdx:rax / a and rdx = the rest, with a sign; the quotient is rounded towards 0. Fill rdx with the sign before (\`cqo\`, or \`cdq\` for 32 bits).
and a, b: a = the bits that a and b both have. ${LOGIC}
or a, b: a = the bits that a or b has. ${LOGIC}
xor a, b: a = the bits in which a and b differ; \`xor a, a\` sets a to 0. ${LOGIC}
not a: a with every bit turned. Sets no flags.
test a, b: Computes a and b for the flags alone: \`test a, a\` says whether a is 0 (ZF) or negative (SF).
andn a, b, c: a = the bits of c that b does not have. Sets SF and ZF.
shl a, n: a = a * 2^n: moves the bits up, zeros come in. n is a number or cl. ${SHIFTED}
sal a, n: The same as \`shl\`.
shr a, n: a = a / 2^n without a sign: moves the bits down, zeros come in. n is a number or cl. ${SHIFTED}
sar a, n: a = a / 2^n with a sign, rounded down: moves the bits down, the sign comes in. n is a number or cl. ${SHIFTED}
rol a, n: Turns the bits of a up by n: those that leave come back below, and the last one is in CF.
ror a, n: Turns the bits of a down by n: those that leave come back above, and the last one is in CF.
rcl a, n: Turns a and CF together up by n.
rcr a, n: Turns a and CF together down by n.
shld a, b, n: Moves a up by n, and the top bits of b come in below.
shrd a, b, n: Moves a down by n, and the low bits of b come in above.
sarx a, b, c: a = b moved down by c bits, with its sign. Sets no flags.
shlx a, b, c: a = b moved up by c bits. Sets no flags.
shrx a, b, c: a = b moved down by c bits, zeros come in. Sets no flags.
rorx a, b, n: a = b turned down by n bits. Sets no flags.
bt a, n: CF = bit n of a.
bts a, n: CF = bit n of a, then that bit becomes 1.
btr a, n: CF = bit n of a, then that bit becomes 0.
btc a, n: CF = bit n of a, then that bit is turned.
bsf a, b: a = the number of the lowest 1 in b. ZF = 1 if b is 0, and a stays as it was.
bsr a, b: a = the number of the highest 1 in b. ZF = 1 if b is 0, and a stays as it was.
tzcnt a, b: a = how many zeros b has below its lowest 1; all its bits if b is 0 (CF = 1).
lzcnt a, b: a = how many zeros b has above its highest 1; all its bits if b is 0 (CF = 1).
popcnt a, b: a = how many ones b has.
bextr a, b, c: a = a run of bits of b: from the bit in the low byte of c, as many as its second byte says.
blsi a, b: a = the lowest 1 of b alone.
blsr a, b: a = b without its lowest 1.
blsmsk a, b: a = ones up to the lowest 1 of b, that one included.
bzhi a, b, c: a = b without the bits from number c on.
pdep a, b, c: Puts the low bits of b, one after the other, where c has ones.
pext a, b, c: Takes the bits of b where c has ones, and puts them together below.
crc32 a, b: a = the CRC-32C checksum a, gone on with b.
jmp a: Goes on at a: a label, or an address in a register or in memory.
call a: Pushes the address of the next instruction, then goes on at a.
ret: Pops an address and goes on there. \`ret n\` then takes n bytes more off the stack.
loop a: rcx = rcx - 1, then goes to a unless rcx is 0. Sets no flags.
loope a: rcx = rcx - 1, then goes to a if rcx is not 0 and ZF = 1.
loopne a: rcx = rcx - 1, then goes to a if rcx is not 0 and ZF = 0.
jrcxz a: Goes to a if rcx is 0.
jecxz a: Goes to a if ecx is 0.
enter n, 0: \`push rbp\`, \`mov rbp, rsp\`, \`sub rsp, n\`.
leave: \`mov rsp, rbp\`, \`pop rbp\`: the end of a function that began with those of \`enter\`.
syscall: Calls Linux: the number of the call in rax, what it takes in rdi, rsi, rdx, r10, r8, r9. The result comes in rax, from -4095 to -1 for an error. rcx and r11 are lost.
int3: A breakpoint: the program stops here, and the panels show its registers and its memory.
int n: Calls the operating system by its interrupt n. 64-bit programs for Linux use \`syscall\`.
nop: Does nothing.
ud2: Is no instruction, on purpose: it stops the program.
hlt: Waits for the operating system's next interrupt; no program may do that.
endbr64: Marks a place that jumps by an address may reach. Does nothing here.
pause: Tells the processor that this is a loop that waits.
cpuid: Fills eax, ebx, ecx and edx with facts about the processor; eax and ecx say which.
rdtsc: edx:eax = a counter that grows steadily.
rdtscp: edx:eax = a counter that grows steadily, and ecx = the number of the processor.
rdrand a: a = random bits; CF = 1 if there were some.
rdseed a: a = random bits from the source itself; CF = 1 if there were some.
mfence: Memory is read and written before this and after it, not across.
lfence: Memory is read before this and after it, not across.
sfence: Memory is written before this and after it, not across.
clc: CF = 0.
stc: CF = 1.
cmc: Turns CF.
cld: DF = 0: the string instructions go up.
std: DF = 1: the string instructions go down.
lahf: ah = SF, ZF, AF, PF and CF.
sahf: SF, ZF, AF, PF and CF = ah.
pushfq: Pushes the flags.
popfq: Pops the flags.
rep: Repeats the string instruction after it rcx times.
repe: Repeats \`cmps\` or \`scas\` at most rcx times, as long as the two are equal.
repz: The same as \`repe\`.
repne: Repeats \`cmps\` or \`scas\` at most rcx times, as long as the two differ.
repnz: The same as \`repne\`.
movsd a, b: a = b, a double of 64 bits. From memory, the rest of a becomes 0; from a register it stays. Without operands: copies 4 bytes from rsi to rdi, then adds 4 to them (subtracts if DF = 1).
movss a, b: a = b, a float of 32 bits. From memory, the rest of a becomes 0; from a register it stays.
movaps a, b: a = b, 16 bytes. An address must be a multiple of 16.
movapd a, b: a = b, 16 bytes. An address must be a multiple of 16.
movups a, b: a = b, 16 bytes, at any address.
movupd a, b: a = b, 16 bytes, at any address.
movdqa a, b: a = b, 16 bytes of integers. An address must be a multiple of 16.
movdqu a, b: a = b, 16 bytes of integers, at any address.
movd a, b: a = b, 32 bits between a vector and a general register or memory; the rest of a becomes 0.
movq a, b: a = b, 64 bits between a vector and a general register or memory; the rest of a becomes 0.
movhps a, b: Loads or stores the upper two floats.
movlps a, b: Loads or stores the lower two floats.
movhpd a, b: Loads or stores the upper double.
movlpd a, b: Loads or stores the lower double.
movhlps a, b: The lower two floats of a = the upper two of b.
movlhps a, b: The upper two floats of a = the lower two of b.
movddup a, b: Both doubles of a = the lower one of b.
movshdup a, b: a = floats 1, 1, 3, 3 of b.
movsldup a, b: a = floats 0, 0, 2, 2 of b.
movmskps a, b: a = the signs of b's floats, one bit each.
movmskpd a, b: a = the signs of b's doubles, one bit each.
pmovmskb a, b: a = the top bit of each byte of b.
movntdq a, b: Stores b, past the caches. The address must be a multiple of 16.
movnti a, b: Stores b, past the caches.
lddqu a, b: a = 16 bytes at any address.
ucomiss a, b: Compares two floats: ZF, PF and CF as \`cmp\` sets them for numbers without a sign; all 1 if one is not a number.
ucomisd a, b: Compares two doubles: ZF, PF and CF as \`cmp\` sets them for numbers without a sign; all 1 if one is not a number.
comiss a, b: Compares two floats, as \`ucomiss\` does.
comisd a, b: Compares two doubles, as \`ucomisd\` does.
cvtsi2ss a, b: a = the integer b as a float.
cvtsi2sd a, b: a = the integer b as a double.
cvtss2si a, b: a = the float b as an integer, rounded to the nearest, a half to the even one.
cvtsd2si a, b: a = the double b as an integer, rounded to the nearest, a half to the even one.
cvttss2si a, b: a = the float b as an integer, rounded towards 0.
cvttsd2si a, b: a = the double b as an integer, rounded towards 0.
cvtss2sd a, b: a = the float b as a double.
cvtsd2ss a, b: a = the double b as a float.
cvtps2pd a, b: Two floats become doubles.
cvtpd2ps a, b: Two doubles become floats.
cvtdq2ps a, b: Four integers of 32 bits become floats.
cvtdq2pd a, b: Two integers of 32 bits become doubles.
cvtps2dq a, b: Four floats become integers of 32 bits, rounded to the nearest.
cvtpd2dq a, b: Two doubles become integers of 32 bits, rounded to the nearest.
cvttps2dq a, b: Four floats become integers of 32 bits, rounded towards 0.
cvttpd2dq a, b: Two doubles become integers of 32 bits, rounded towards 0.
pshufd a, b, n: a = four integers of b; each two bits of n choose one.
pshuflw a, b, n: The lower four words of a = those of b that each two bits of n choose.
pshufhw a, b, n: The upper four words of a = those of b that each two bits of n choose.
cmpss a, b, n: Compares two floats; n says how: 0 for =, 1 for <, 2 for ≤. a = all ones if so, else 0.
cmpsd a, b, n: Compares two doubles; n says how: 0 for =, 1 for <, 2 for ≤. a = all ones if so, else 0. Without operands: compares 4 bytes at rsi with those at rdi, then adds 4 to them.
cmpps a, b, n: Compares each float; n says how: 0 for =, 1 for <, 2 for ≤. Each of a = all ones if so, else 0.
cmppd a, b, n: Compares each double; n says how: 0 for =, 1 for <, 2 for ≤. Each of a = all ones if so, else 0.
pslldq a, n: a = a moved up by n bytes.
psrldq a, n: a = a moved down by n bytes.
vpslldq a, b, n: a = b moved up by n bytes, in each half of 16.
vpsrldq a, b, n: a = b moved down by n bytes, in each half of 16.
blendvps a, b: Each float of a = b's where xmm0 has its top bit there.
blendvpd a, b: Each double of a = b's where xmm0 has its top bit there.
pblendvb a, b: Each byte of a = b's where xmm0 has its top bit there.
vblendvps a, b, c, d: Each float of a = c's where d has its top bit, else b's.
vblendvpd a, b, c, d: Each double of a = c's where d has its top bit, else b's.
vpblendvb a, b, c, d: Each byte of a = c's where d has its top bit, else b's.
movntps a, b: Stores b, past the caches. The address must be a multiple of 16.
movntpd a, b: Stores b, past the caches. The address must be a multiple of 16.
movntdqa a, b: a = b, 16 bytes. The address must be a multiple of 16.
vpmaskmovd a, b, c: Loads or stores the integers of 32 bits whose mask has its top bit; the mask is b.
vpmaskmovq a, b, c: Loads or stores the integers of 64 bits whose mask has its top bit; the mask is b.
vmovsd a, b: a = b, a double of 64 bits; the rest of a becomes 0. Of registers, \`vmovsd a, b, c\`: the lower double of c, and the upper one of b.
vmovss a, b: a = b, a float of 32 bits; the rest of a becomes 0. Of registers, \`vmovss a, b, c\`: the lowest float of c, and the others of b.
phminposuw a, b: The smallest word of b and its number.
ptest a, b: ZF = 1 if a and b have no bit in common; CF = 1 if b has none that a lacks.
extractps a, b, n: a = float n of b, as its bits.
pcmpistri a, b, n: Compares two texts that end with a 0; ecx = the place that n asks for.
pcmpistrm a, b, n: Compares two texts that end with a 0; xmm0 = which places are so.
pcmpestri a, b, n: Compares two texts whose lengths are in eax and edx; ecx = the place that n asks for.
pcmpestrm a, b, n: Compares two texts whose lengths are in eax and edx; xmm0 = which places are so.
ldmxcsr a: Sets how floating point rounds and stops. Only the usual way, 0x1f80, works here.
stmxcsr a: Stores how floating point rounds and stops.
maskmovdqu a, b: Stores the bytes of a where b's bytes have their top bit, at rdi.
prefetcht0 a: Tells the processor that this memory is needed soon.
prefetchnta a: Tells the processor that this memory is needed once, soon.
vzeroupper: The upper halves of all ymm registers = 0.
vzeroall: All ymm registers = 0.
vbroadcastss a, b: Every float of a = b.
vbroadcastsd a, b: Every double of a = b.
vbroadcastf128 a, b: Both halves of a = the 16 bytes at b.
vbroadcasti128 a, b: Both halves of a = the 16 bytes at b.
vpbroadcastb a, b: Every byte of a = the lowest of b.
vpbroadcastw a, b: Every word of a = the lowest of b.
vpbroadcastd a, b: Every integer of 32 bits of a = the lowest of b.
vpbroadcastq a, b: Every integer of 64 bits of a = the lowest of b.
vextractf128 a, b, n: a = the lower (n = 0) or the upper (n = 1) half of b.
vextracti128 a, b, n: a = the lower (n = 0) or the upper (n = 1) half of b.
vinsertf128 a, b, c, n: a = b with c as its lower (n = 0) or upper (n = 1) half.
vinserti128 a, b, c, n: a = b with c as its lower (n = 0) or upper (n = 1) half.
vperm2f128 a, b, c, n: a = two halves of b and c, chosen by n.
vperm2i128 a, b, c, n: a = two halves of b and c, chosen by n.
vpermq a, b, n: a = four integers of 64 bits of b; each two bits of n choose one.
vpermpd a, b, n: a = four doubles of b; each two bits of n choose one.
vpermd a, b, c: Each integer of 32 bits of a = the one of c whose number is in b.
vpermps a, b, c: Each float of a = the one of c whose number is in b.
vpermilps a, b, c: Each float of a = one of the same half of b, chosen by c.
vpermilpd a, b, c: Each double of a = one of the same half of b, chosen by c.
vmaskmovps a, b, c: Loads or stores the floats whose mask has its top bit; the mask is b.
vmaskmovpd a, b, c: Loads or stores the doubles whose mask has its top bit; the mask is b.
vtestps a, b: Sets ZF and CF as \`ptest\` does, by the signs of the floats.
vtestpd a, b: Sets ZF and CF as \`ptest\` does, by the signs of the doubles.
vcvtph2ps a, b: Floats of 16 bits become floats of 32.
vcvtps2ph a, b, n: Floats of 32 bits become floats of 16; n says how to round.
vpsllvd a, b, c: Moves each integer of 32 bits of b up by its own number of bits in c.
vpsllvq a, b, c: Moves each integer of 64 bits of b up by its own number of bits in c.
vpsrlvd a, b, c: Moves each integer of 32 bits of b down by its own number of bits in c.
vpsrlvq a, b, c: Moves each integer of 64 bits of b down by its own number of bits in c.
vpsravd a, b, c: Moves each integer of 32 bits of b down by its own number of bits in c, with its sign.
vpblendd a, b, c, n: Each integer of 32 bits of a = b's or c's, by a bit of n.
fld a: Pushes a, from memory or from the stack of the old floating-point unit, onto that stack.
fst a: a = st0.
fstp a: a = st0, then pops it.
fild a: Pushes the integer a.
fist a: a = st0 as an integer, rounded to the nearest.
fistp a: a = st0 as an integer, rounded to the nearest, then pops it.
fisttp a: a = st0 as an integer, rounded towards 0, then pops it.
fxch a: st0 and a change places.
fadd a: st0 = st0 + a.
faddp: st1 = st1 + st0, then pops st0.
fsubp: st1 = st1 - st0, then pops st0.
fsubrp: st1 = st0 - st1, then pops st0.
fdivp: st1 = st1 / st0, then pops st0.
fdivrp: st1 = st0 / st1, then pops st0.
fcmovb a: st0 = a if CF = 1.
fcmovnb a: st0 = a if CF = 0.
fcmove a: st0 = a if ZF = 1.
fcmovne a: st0 = a if ZF = 0.
fsub a: st0 = st0 - a.
fsubr a: st0 = a - st0.
fmul a: st0 = st0 * a.
fmulp: st1 = st1 * st0, then pops st0.
fdiv a: st0 = st0 / a.
fdivr a: st0 = a / st0.
fiadd a: st0 = st0 + the integer a.
fisub a: st0 = st0 - the integer a.
fimul a: st0 = st0 * the integer a.
fidiv a: st0 = st0 / the integer a.
fsqrt: st0 = its square root.
fabs: st0 = st0 without its sign.
fchs: st0 = -st0.
fsin: st0 = its sine, in radians.
fcos: st0 = its cosine, in radians.
fsincos: st0 = its sine, then pushes its cosine.
fptan: st0 = its tangent, then pushes 1.
fpatan: st1 = the angle whose tangent is st1 / st0, then pops st0.
frndint: st0 = the nearest integer.
fscale: st0 = st0 * 2^st1, st1 rounded towards 0.
fprem: st0 = the rest of st0 / st1, or a step towards it (C2 = 1).
f2xm1: st0 = 2^st0 - 1, for st0 from -1 to 1.
fyl2x: st1 = st1 * log2(st0), then pops st0.
fyl2xp1: st1 = st1 * log2(st0 + 1), then pops st0.
fxtract: st0 = its exponent, then pushes its fraction.
fld1: Pushes 1.
fldz: Pushes 0.
fldpi: Pushes π.
fldl2e: Pushes log2(e).
fldl2t: Pushes log2(10).
fldlg2: Pushes log10(2).
fldln2: Pushes ln(2).
fcomi a: Compares st0 with a: ZF, PF and CF as \`ucomisd\` sets them.
fcomip a: Compares st0 with a as \`fcomi\` does, then pops st0.
fucomi a: Compares st0 with a as \`fcomi\` does.
fucomip a: Compares st0 with a as \`fcomi\` does, then pops st0.
fcom a: Compares st0 with a; the answer is in the unit's status word (\`fnstsw ax\`).
fcomp a: Compares st0 with a as \`fcom\` does, then pops st0.
fcompp: Compares st0 with st1 as \`fcom\` does, then pops both.
fucompp: Compares st0 with st1 as \`fcom\` does, then pops both.
ftst: Compares st0 with 0; the answer is in the unit's status word.
fxam: Says in the unit's status word what kind of number st0 is.
fnstsw a: a = the unit's status word.
fldcw a: Sets the unit's control word: how it rounds, and with which precision.
fnstcw a: a = the unit's control word.
fninit: Sets the old floating-point unit to its start.
finit: Sets the old floating-point unit to its start.
fincstp: Turns the unit's stack by one, without a pop.
fdecstp: Turns the unit's stack by one, without a push.
ffree a: Marks a register of the unit's stack as empty.
fwait: Waits for the old floating-point unit.
`;

/** What the many instructions on vectors of floating point do to each pair of numbers. */
const FLOATS: Record<string, string> = {
  add: "b + c",
  sub: "b - c",
  mul: "b * c",
  div: "b / c",
  min: "the smaller of b and c; c if one is not a number",
  max: "the larger of b and c; c if one is not a number",
};
const BITS: Record<string, string> = {
  and: "the bits that b and c both have",
  or: "the bits that b or c has",
  xor: "the bits in which b and c differ",
  andn: "the bits of c that b does not have",
};
const FLOAT_KINDS: Record<string, string> = {
  ss: "one float of 32 bits",
  sd: "one double, a float of 64 bits",
  ps: "each float of 32 bits",
  pd: "each double, a float of 64 bits",
};
/** Those on vectors of integers, by the letters of the sizes they are for. */
const INTEGERS: [stem: string, sizes: string, what: string][] = [
  ["padd", "bwdq", "b + c"],
  ["psub", "bwdq", "b - c"],
  ["padds", "bw", "b + c with a sign, held at the ends of its range"],
  ["psubs", "bw", "b - c with a sign, held at the ends of its range"],
  ["paddus", "bw", "b + c without a sign, held at the end of its range"],
  ["psubus", "bw", "b - c without a sign, held at 0"],
  ["pmull", "wd", "the low half of b * c"],
  ["pmulh", "w", "the high half of b * c, with a sign"],
  ["pmulhu", "w", "the high half of b * c, without a sign"],
  ["pcmpeq", "bwdq", "all ones where b = c, else 0"],
  ["pcmpgt", "bwdq", "all ones where b > c with a sign, else 0"],
  ["pmins", "bwd", "the smaller, with a sign"],
  ["pmaxs", "bwd", "the larger, with a sign"],
  ["pminu", "bwd", "the smaller, without a sign"],
  ["pmaxu", "bwd", "the larger, without a sign"],
  ["pavg", "bw", "the mean of b and c, rounded up"],
  ["psign", "bwd", "b, 0 or -b, by the sign of c"],
  ["phadd", "wd", "the sums of neighbours, b's first and then c's"],
  ["phsub", "wd", "the differences of neighbours, b's first and then c's"],
];
const SHIFTS: [stem: string, sizes: string, what: string][] = [
  ["psll", "wdq", "moved up by c bits"],
  ["psrl", "wdq", "moved down by c bits, zeros come in"],
  ["psra", "wd", "moved down by c bits, with its sign"],
];
/** What else has a form with `v` and one operand more. */
const PAIRS: [name: string, what: string][] = [
  ["pand", "a = the bits that b and c both have."],
  ["por", "a = the bits that b or c has."],
  ["pxor", "a = the bits in which b and c differ; of a register with itself, 0."],
  ["pandn", "a = the bits of c that b does not have."],
  ["haddps", "a = the sums of neighbouring floats, b's first and then c's."],
  ["haddpd", "a = the sums of neighbouring doubles, b's first and then c's."],
  ["hsubps", "a = the differences of neighbouring floats, b's first and then c's."],
  ["hsubpd", "a = the differences of neighbouring doubles, b's first and then c's."],
  ["addsubps", "a = b - c for the even floats, b + c for the odd ones."],
  ["addsubpd", "a = b - c for the even doubles, b + c for the odd ones."],
  ["unpcklps", "a = the lower floats of b and c in turn."],
  ["unpckhps", "a = the upper floats of b and c in turn."],
  ["unpcklpd", "a = the lower double of b, then that of c."],
  ["unpckhpd", "a = the upper double of b, then that of c."],
  ["punpcklbw", "a = the lower bytes of b and c in turn."],
  ["punpckhbw", "a = the upper bytes of b and c in turn."],
  ["punpcklwd", "a = the lower words of b and c in turn."],
  ["punpckhwd", "a = the upper words of b and c in turn."],
  ["punpckldq", "a = the lower integers of 32 bits of b and c in turn."],
  ["punpckhdq", "a = the upper integers of 32 bits of b and c in turn."],
  ["punpcklqdq", "a = the lower 64 bits of b, then those of c."],
  ["punpckhqdq", "a = the upper 64 bits of b, then those of c."],
  [
    "pshufb",
    "Each byte of a = the byte of b whose number is in c; 0 if the top bit of c's byte is 1.",
  ],
  [
    "psadbw",
    "a = the sums of the differences of the bytes of b and c, without a sign, for each half.",
  ],
  ["pmaddwd", "Multiplies the words of b and c, and adds each two products."],
  [
    "pmaddubsw",
    "Multiplies the bytes of b without a sign by those of c with one, and adds each two products.",
  ],
  ["pmulhrsw", "a = b * c for fractions of 15 bits, rounded."],
  ["pmuludq", "Multiplies the even integers of 32 bits of b and c into two of 64, without a sign."],
  ["pmuldq", "Multiplies the even integers of 32 bits of b and c into two of 64, with a sign."],
  [
    "packsswb",
    "a = the words of b and then of c as bytes, held at the ends of their range, with a sign.",
  ],
  ["packuswb", "a = the words of b and then of c as bytes, held between 0 and 255."],
  [
    "packssdw",
    "a = the integers of 32 bits of b and then of c as words, held at the ends of their range.",
  ],
  [
    "packusdw",
    "a = the integers of 32 bits of b and then of c as words, held between 0 and 65535.",
  ],
];
const BLENDS: [name: string, what: string][] = [
  [
    "dpps",
    "Multiplies the floats that the upper four bits of n choose and adds them up; the lower four say where the sum goes.",
  ],
  [
    "dppd",
    "Multiplies the doubles that bits 4 and 5 of n choose and adds them up; bits 0 and 1 say where the sum goes.",
  ],
  ["shufps", "a = two floats of b, then two of c; each two bits of n choose one."],
  ["shufpd", "a = a double of b, then one of c; each bit of n chooses one."],
  ["palignr", "a = b and c as one value of 32 bytes, moved down by n bytes."],
  [
    "pclmulqdq",
    "Multiplies two values of 64 bits without carries; n chooses the halves of b and c.",
  ],
  ["insertps", "Puts a float of c into b; n says which, where, and what becomes 0."],
  ["mpsadbw", "a = eight sums of differences of four bytes of b and c; n chooses which."],
  ["blendps", "Each float of a = b's or c's, by a bit of n."],
  ["blendpd", "Each double of a = b's or c's, by a bit of n."],
  ["pblendw", "Each word of a = b's or c's, by a bit of n."],
];
const COMPARE: [name: string, what: string][] = [
  ["eq", "b = c"],
  ["lt", "b < c"],
  ["le", "b ≤ c"],
  ["unord", "one of them is not a number"],
  ["neq", "b ≠ c, or one is not a number"],
  ["nlt", "b < c is not so"],
  ["nle", "b ≤ c is not so"],
  ["ord", "both are numbers"],
];
/** The further ones of the forms with `v`. */
const COMPARE_V: [name: string, what: string][] = [
  ["gt", "b > c"],
  ["ge", "b ≥ c"],
  ["ngt", "b > c is not so"],
  ["nge", "b ≥ c is not so"],
  ["true", "anything"],
  ["false", "nothing"],
];
const WIDTHS: Record<string, string> = {
  b: "bytes",
  w: "words",
  d: "integers of 32 bits",
  q: "integers of 64 bits",
};

const all = new Map<string, Help>();
const add = (name: string, operands: string, summary: string) =>
  all.set(name, { form: operands ? `${name} ${operands}` : name, summary });

for (const line of TABLE.trim().split("\n")) {
  const [, form = "", summary = ""] = /^(.*?): (.*)$/.exec(line) ?? [];
  all.set(/^\S+/.exec(form)?.[0] ?? "", { form, summary });
}
for (const [names, when] of CONDITIONS)
  for (const c of names.split(" ")) {
    add(`j${c}`, "a", `Goes to a if, after \`cmp a, b\`: ${when}.`);
    add(`set${c}`, "a", `The byte a = 1 if, after \`cmp a, b\`: ${when}; else 0.`);
    add(`cmov${c}`, "a, b", `a = b if, after \`cmp a, b\`: ${when}. Else a stays.`);
  }
for (const [size, what] of Object.entries(LETTERS)) {
  const register = { b: "al", w: "ax", d: "eax", q: "rax" }[size] ?? "";
  const step = `add ${what} to them (subtract if DF = 1)`;
  if (size !== "d")
    add(
      `movs${size}`,
      "",
      `Copies ${what} from rsi to rdi, then ${step.replace("add", "adds")}. With \`rep\`: rcx times.`,
    );
  add(
    `stos${size}`,
    "",
    `Stores ${register} at rdi, then adds ${what} to rdi (subtracts if DF = 1). With \`rep\`: rcx times.`,
  );
  add(
    `lods${size}`,
    "",
    `Loads ${register} from rsi, then adds ${what} to rsi (subtracts if DF = 1).`,
  );
  add(
    `scas${size}`,
    "",
    `Compares ${register} with the memory at rdi, then adds ${what} to rdi (subtracts if DF = 1). With \`repne\` it searches.`,
  );
  if (size !== "d")
    add(
      `cmps${size}`,
      "",
      `Compares the memory at rsi with that at rdi, then ${step.replace("add", "adds")}. With \`repe\` it goes to the first difference.`,
    );
}
/** One with the result in its first operand too, and one with \`v\` that leaves both as they are. */
const both = (name: string, what: string, more = "") => {
  const old = `a, b${more}`;
  // With two operands, the first is what the second one is with three.
  const two = what.replace(/\bb\b/g, "\0").replace(/\bc\b/g, "b").replaceAll("\0", "a");
  add(name, old, two);
  add(`v${name}`, `a, b, c${more}`, `${what} The rest of the register becomes 0.`);
};
for (const [kind, of] of Object.entries(FLOAT_KINDS)) {
  for (const [name, what] of Object.entries(FLOATS))
    both(`${name}${kind}`, `a = ${what}, for ${of}.`);
  for (const [name, what] of COMPARE)
    both(`cmp${name}${kind}`, `a = all ones if ${what}, else 0, for ${of}.`);
  for (const [name, what] of COMPARE_V)
    add(`vcmp${name}${kind}`, "a, b, c", `a = all ones if ${what}, else 0, for ${of}.`);
  add(
    `vcmp${kind}`,
    "a, b, c, n",
    `Compares b with c for ${of}; n from 0 to 31 says how. a = all ones if so, else 0.`,
  );
  if (kind.startsWith("s")) {
    const rest = "The rest of a is that of b.";
    add(`vsqrt${kind}`, "a, b, c", `a = the square root of c, for ${of}. ${rest}`);
    add(
      `vround${kind}`,
      "a, b, c, n",
      `a = c rounded, for ${of}: n = 0 to the nearest, 1 down, 2 up, 3 towards 0. ${rest}`,
    );
    add(`vcvtsi2${kind}`, "a, b, c", `a = the integer c, for ${of}. ${rest}`);
  }
  add(`sqrt${kind}`, "a, b", `a = the square root of b, for ${of}.`);
  add(
    `round${kind}`,
    "a, b, n",
    `a = b rounded, for ${of}: n = 0 to the nearest, 1 down, 2 up, 3 towards 0.`,
  );
  if (kind.startsWith("p"))
    for (const [name, what] of Object.entries(BITS)) both(`${name}${kind}`, `a = ${what}.`);
  if (kind.endsWith("s")) {
    add(`rcp${kind}`, "a, b", `a = 1 / b, for ${of}, near enough for 12 bits.`);
    if (kind === "ss") {
      add(
        "vrcpss",
        "a, b, c",
        `a = 1 / c, for ${of}, near enough for 12 bits. The rest of a is that of b.`,
      );
      add(
        "vrsqrtss",
        "a, b, c",
        `a = 1 / the square root of c, for ${of}, near enough for 12 bits. The rest of a is that of b.`,
      );
    }
    add(
      `rsqrt${kind}`,
      "a, b",
      `a = 1 / the square root of b, for ${of}, near enough for 12 bits.`,
    );
  }
  for (const order of ["132", "213", "231"]) {
    const [x, y, z] =
      order === "132" ? ["a", "c", "b"] : order === "213" ? ["b", "a", "c"] : ["b", "c", "a"];
    add(`vfmadd${order}${kind}`, "a, b, c", `a = ${x} * ${y} + ${z}, rounded once, for ${of}.`);
    add(`vfmsub${order}${kind}`, "a, b, c", `a = ${x} * ${y} - ${z}, rounded once, for ${of}.`);
    add(`vfnmadd${order}${kind}`, "a, b, c", `a = -(${x} * ${y}) + ${z}, rounded once, for ${of}.`);
    add(`vfnmsub${order}${kind}`, "a, b, c", `a = -(${x} * ${y}) - ${z}, rounded once, for ${of}.`);
  }
}
for (const [stem, sizes, what] of [...INTEGERS, ...SHIFTS])
  for (const size of sizes)
    both(
      `${stem}${size}`,
      stem.startsWith("ps") && SHIFTS.some(([s]) => s === stem)
        ? `a = b with each of its ${WIDTHS[size]} ${what}.`
        : `a = ${what}, for its ${WIDTHS[size]}.`,
    );
for (const size of "bwd")
  add(`pabs${size}`, "a, b", `a = b without its signs, for its ${WIDTHS[size]}.`);
for (const from of "bwd")
  for (const to of "wdq")
    if ("bwdq".indexOf(to) > "bwdq".indexOf(from))
      for (const [letter, how] of [
        ["z", "zeros above"],
        ["s", "their sign above"],
      ] as const)
        add(
          `pmov${letter}x${from}${to}`,
          "a, b",
          `The lower ${WIDTHS[from]} of b become ${WIDTHS[to]}, with ${how}.`,
        );
for (const size of "bwdq") {
  add(`pextr${size}`, "a, b, n", `a = number n of b's ${WIDTHS[size]}.`);
  add(`pinsr${size}`, "a, b, n", `Number n of a's ${WIDTHS[size]} = b.`);
  add(`vpextr${size}`, "a, b, n", `a = number n of b's ${WIDTHS[size]}.`);
  add(`vpinsr${size}`, "a, b, c, n", `a = b, with number n of its ${WIDTHS[size]} = c.`);
}
for (const [name, what] of PAIRS) both(name, what);
for (const [name, what] of BLENDS) both(name, what, ", n");
for (const [index, i] of [
  ["d", "32"],
  ["q", "64"],
] as const)
  for (const [kind, what] of [
    ["ps", "floats"],
    ["pd", "doubles"],
    ["d", "integers of 32 bits"],
    ["q", "integers of 64 bits"],
  ] as const)
    add(
      `v${kind.length === 1 ? "p" : ""}gather${index}${kind}`,
      "a, [b], c",
      `Loads ${what} from addresses whose indices of ${i} bits are in a vector of \`b\`, where c has its top bit; c becomes 0.`,
    );
// Those whose form with \`v\` has the same operands.
for (const name of [...all.keys()])
  if (
    /^(mov(ap|up|dq|d$|q$|[hl]p|s[hl]dup|ddup|msk|nt[dp])|pmovmskb|lddqu|u?comis|cvt[^s]|cvtt|cvts[ds]2si|pshuf[dlh]|ptest|pabs|pmov[sz]x|sqrtp|roundp|rcpp|rsqrtp|(ld|st)mxcsr|extractps|phminposuw|pcmp[ei]str|maskmovdqu)/.test(
      name,
    ) &&
    !all.has(`v${name}`)
  ) {
    const { form, summary } = all.get(name) ?? { form: "", summary: "" };
    // These set a vector register; the others store, compare, or set a general register or flags.
    const sets =
      summary.startsWith("a = ") &&
      !summary.includes("becomes 0") &&
      !/^(pmovmskb|movmsk|extractps|cvtt?s[sd]2si|movnt[dp])/.test(name);
    const wide = summary
      .replace("16 bytes", "16 or 32 bytes")
      .replace("a multiple of 16", "a multiple of the vector's length");
    const half = /^(movddup|movs[hl]dup|pshuf)/.test(name);
    const more = [
      /^(Two|Four) .* become/.test(summary) ? " With a `ymm` register, twice as many." : "",
      half ? " Of a `ymm` register, each half by itself." : "",
      sets ? " The rest of the register becomes 0." : "",
    ];
    all.set(`v${name}`, { form: `v${form}`, summary: `${wide}${more.join("")}` });
  }

for (const [name, which, others] of [
  ["vmovhps", "upper two floats", "lower"],
  ["vmovlps", "lower two floats", "upper"],
  ["vmovhpd", "upper double", "lower"],
  ["vmovlpd", "lower double", "upper"],
] as const)
  add(
    name,
    "a, b",
    `Stores the ${which} of b at a. To load, \`${name} a, b, c\`: the ${which} of a from c, and the ${others} of b.`,
  );

/** Every instruction this file has words for, as Intel and NASM name it. */
export const INSTRUCTIONS: ReadonlyMap<string, Help> = all;

/** AT&T's own names. */
const ATT: Record<string, string> = {
  cbtw: "cbw",
  cwtl: "cwde",
  cltq: "cdqe",
  cwtd: "cwd",
  cltd: "cdq",
  cqto: "cqo",
  movslq: "movsxd",
  xlat: "xlatb",
  movabsq: "movabs",
};
const SUFFIXED =
  /^(mov|lea|add|sub|adc|sbb|and|or|xor|cmp|test|inc|dec|neg|not|mul|imul|div|idiv|sh[lr]|sa[lr]|ro[lr]|rc[lr]|sh[lr]d|bt[src]?|bs[fr]|push|pop|call|jmp|ret|leave|enter|xchg|xadd|cmpxchg|bswap|popcnt|[lt]zcnt|pushf|popf|cmov\w+|cvtt?s[ds]2si|cvtsi2s[ds]|fi?(?:ld|stp?|add|subr?|mul|divr?|comp?)|fisttp|crc32|movbe|andn|bextr|bzhi|bls\w+|pdep|pext|mulx|[sr]\w{2}x|adcx|adox|rdrand|rdseed)([bwlqst])$/;

/** The name of an instruction that a text in the GNU syntax writes, as this file has it. */
function gnuName(name: string): string | undefined {
  if (ATT[name]) return ATT[name];
  if (/^movs[bw][wlq]$/.test(name)) return "movsx";
  if (/^movz[bw][wlq]$/.test(name)) return "movzx";
  // The string instructions have `l` where Intel has `d`.
  const string = /^(movs|stos|lods|scas|cmps)l$/.exec(name)?.[1];
  if (string) return `${string}d`;
  // AT&T's assembler gave these two pairs each other's names, and all others kept it.
  if (/^f(sub|div)r?p$/.test(name))
    return name.endsWith("rp") ? name.replace("rp", "p") : name.replace(/p$/, "rp");
  if (all.has(name)) return name;
  const stem = SUFFIXED.exec(name)?.[1];
  if (!stem) return undefined;
  if (/^(push|pop)f$/.test(stem)) return `${stem}q`;
  return all.has(stem) ? stem : undefined;
}

/** `form` in AT&T's order: the result last. */
function turned(form: string): string {
  const [, name = "", operands = ""] = /^(\S+)\s*(.*)$/.exec(form) ?? [];
  if (!operands) return form;
  const list = operands.split(", ").reverse();
  // A number has its sign, and an address its brackets.
  return `${name} ${list.map((o) => (/^[n0]$/.test(o) ? `$${o}` : o.replace(/^\[(.*)\]$/, "($1)"))).join(", ")}`;
}

/** What the reader wants to know of an instruction; `att`: its operands are in AT&T's order. */
export function help(written: string, syntax: Syntax, att = syntax === "gnu"): Help | undefined {
  const name = written.toLowerCase();
  // `vcmplt_oqpd` differs from `vcmpltpd` in what it does with what is not a number.
  const plain = name.replace(/^(vcmp[a-z]+)_[a-z]{2}([ps][sd])$/, "$1$2");
  const known = syntax === "gnu" ? gnuName(plain) : plain;
  const found = known === undefined ? undefined : all.get(known);
  if (!found || known === undefined) return undefined;
  const form = found.form.replace(known, name);
  // Of 8 bytes as `movl` is of 4, and the vectors' instruction of that name.
  if (syntax === "gnu" && name === "movq")
    return {
      form: att ? turned(form) : form,
      summary:
        "a = b, 64 bits: registers, vectors, memory or a number. One of the two may be in memory, not both; the rest of a vector becomes 0.",
    };
  return att
    ? { form: turned(form), summary: found.summary.replace(ADDRESS.intel, ADDRESS.att) }
    : { form, summary: found.summary };
}

/** What each general register is for by the convention of Linux's functions. */
const USES: Record<string, string> = {
  rax: "The result of a function, and the number and the result of a system call",
  rbx: "A function gives it back as it was",
  rcx: "The 4th argument of a function; how often `rep` and `loop` repeat. A system call changes it",
  rdx: "The 3rd argument of a function or a system call; the upper half for `mul` and `div`",
  rsp: "The top of the stack, where `push` and `call` store",
  rbp: "The start of a function's part of the stack, if it keeps one. A function gives it back as it was",
  rsi: "The 2nd argument of a function or a system call; where string instructions read",
  rdi: "The 1st argument of a function or a system call; where string instructions write",
  r8: "The 5th argument of a function or a system call",
  r9: "The 6th argument of a function or a system call",
  r10: "The 4th argument of a system call",
  r11: "Free for any use. A system call changes it",
  r12: "A function gives it back as it was",
  r13: "A function gives it back as it was",
  r14: "A function gives it back as it was",
  r15: "A function gives it back as it was",
};
/** The parts of each general register: 64, 32, 16 and 8 bits. */
export const PARTS: Record<string, string[]> = Object.fromEntries(
  Object.keys(USES).map((name) => {
    if (/^r\d/.test(name)) return [name, [name, `${name}d`, `${name}w`, `${name}b`]];
    const short = name.slice(1);
    return [name, [name, `e${short}`, short, short.endsWith("x") ? `${short[0]}l` : `${short}l`]];
  }),
);

/** A register, if `name` is one. */
export function register(written: string, att = false): string | undefined {
  const name = written.toLowerCase();
  for (const [whole, parts] of Object.entries(PARTS)) {
    const at = parts.indexOf(name);
    const high = /^[abcd]h$/.test(name) && whole === `r${name[0]}x`;
    if (at < 0 && !high) continue;
    const part = high
      ? `Bits 8 to 15 of \`${whole}\`. `
      : at === 0
        ? ""
        : `The low ${64 >> at} bits of \`${whole}\`${at === 1 ? "; to write them sets the upper half to 0" : ""}. `;
    return `${part}${USES[whole]}.`;
  }
  if (/^xmm(\d|1[0-5])$/.test(name))
    return `A vector of 16 bytes, the lower half of \`y${name.slice(1)}\`. ${name <= "xmm7" && name.length === 4 ? "The first eight take a function's arguments of floating point, and `xmm0` its result." : "Free for any use."}`;
  if (/^ymm(\d|1[0-5])$/.test(name))
    return `A vector of 32 bytes; its lower half is \`x${name.slice(1)}\`.`;
  if (/^st\d?$/.test(name))
    return "A register of the old floating-point unit, whose eight registers of 80 bits are a stack; `st0` is its top.";
  if (name === "rip")
    return `The address of the next instruction. \`${att ? "name(%rip)" : "[rip + name]"}\` finds a label from there.`;
  return undefined;
}

/** The words of each assembler that are no instruction. */
export const DIRECTIVES: Record<Syntax, Record<string, [form: string, summary: string]>> = {
  nasm: {
    section: [
      "section .data",
      "What follows goes into this part of the program: `.text` for code, `.rodata` for data that stays, `.data`, `.bss` for zeros.",
    ],
    segment: ["segment .data", "The same as `section`."],
    global: [
      "global _start",
      "Makes a label known outside of this text; the linker starts the program at `_start`.",
    ],
    extern: ["extern name", "Says that another file has this label. Here the program is one text."],
    default: [
      "default rel",
      "`[name]` is an address from the next instruction, as 64-bit programs write it; `default abs`: a plain address.",
    ],
    bits: ["bits 64", "The kind of code. Programs here have 64 bits, also without this."],
    align: ["align 16", "Fills up, so that the address of what follows is a multiple of this."],
    alignb: ["alignb 16", "As `align`, in `.bss`."],
    equ: [
      "name equ 10",
      "Gives a number a name. `$ - text` is the distance from the label `text` to here.",
    ],
    times: ["times 4 db 0", "Repeats an instruction or data."],
    dup: ["db 4 dup (0)", "Repeats the values in the brackets."],
    incbin: ['incbin "file"', "Puts a file in here. There are no other files."],
    struc: [
      "struc point",
      "Names the places in a piece of memory: `.x: resd 1`, up to `endstruc`.",
    ],
    endstruc: ["endstruc", "Ends `struc`."],
    istruc: ["istruc point", "Data in the form of a `struc`: `at point.x, dd 1`, up to `iend`."],
    iend: ["iend", "Ends `istruc`."],
    db: ['db "text", 10', "Data of 1 byte each: numbers, characters, texts."],
    dw: ["dw 1, 2", "Data of 2 bytes each."],
    dd: ["dd 1, 2.5", "Data of 4 bytes each; a number with a point is a float."],
    dq: ["dq 1, 2.5", "Data of 8 bytes each; a number with a point is a double."],
    dt: ["dt 2.5", "Data of 10 bytes, for the old floating-point unit."],
    do: ["do 1", "Data of 16 bytes."],
    resb: ["resb 64", "Room for this many bytes, in `.bss`."],
    resw: ["resw 8", "Room for this many times 2 bytes, in `.bss`."],
    resd: ["resd 8", "Room for this many times 4 bytes, in `.bss`."],
    resq: ["resq 8", "Room for this many times 8 bytes, in `.bss`."],
    reso: ["reso 8", "Room for this many times 16 bytes, in `.bss`."],
    byte: ["inc byte [name]", "The memory has 1 byte."],
    word: ["inc word [name]", "The memory has 2 bytes."],
    dword: ["inc dword [name]", "The memory has 4 bytes."],
    qword: ["inc qword [name]", "The memory has 8 bytes."],
    oword: ["movdqu oword [name], xmm0", "The memory has 16 bytes."],
    yword: ["vmovdqu yword [name], ymm0", "The memory has 32 bytes."],
    rel: ["[rel name]", "An address from the next instruction."],
    abs: ["[abs name]", "A plain address."],
    strict: ["push strict dword 1", "Do not take a shorter form."],
    "%define": ["%define name text", "Puts `text` wherever `name` stands."],
    "%assign": ["%assign i i+1", "Gives a name a number, and may do so again."],
    "%macro": [
      "%macro name 2",
      "Begins a macro with that many arguments, `%1` and `%2`, up to `%endmacro`.",
    ],
    "%endmacro": ["%endmacro", "Ends `%macro`."],
    "%rep": ["%rep 4", "Repeats the lines up to `%endrep`."],
    "%endrep": ["%endrep", "Ends `%rep`."],
    "%if": ["%if n > 1", "The lines up to `%else` or `%endif` count only if this is so."],
    "%ifdef": [
      "%ifdef name",
      "The lines up to `%else` or `%endif` count only if the name is defined.",
    ],
    "%else": ["%else", "The other lines of `%if`."],
    "%endif": ["%endif", "Ends `%if`."],
    "%strlen": ["%strlen n 'text'", "Gives a name the length of a text."],
    "%error": ['%error "text"', "Stops the assembler with this text."],
    "%include": ['%include "file"', "Reads another file. There are none here."],
  },
  gnu: {
    ".text": [".text", "What follows is code."],
    ".data": [".data", "What follows is data that the program may change."],
    ".bss": [".bss", "What follows is room that starts as zeros."],
    ".section": [
      ".section .rodata",
      "What follows goes into this part of the program: `.text` for code, `.rodata` for data that stays, `.data`, `.bss` for zeros.",
    ],
    ".globl": [
      ".globl _start",
      "Makes a label known outside of this text; the linker starts the program at `_start`, and C at `main`.",
    ],
    ".global": [".global _start", "The same as `.globl`."],
    ".intel_syntax": [
      ".intel_syntax noprefix",
      "From here on, operands are written as Intel does: `mov rax, 1`, the result first, without `%` and `$`.",
    ],
    ".att_syntax": [
      ".att_syntax",
      "From here on, operands are written as AT&T does: `mov $1, %rax`, the result last.",
    ],
    ".byte": [".byte 1, 'a'", "Data of 1 byte each."],
    ".short": [".short 1, 2", "Data of 2 bytes each."],
    ".word": [".word 1, 2", "Data of 2 bytes each."],
    ".long": [".long 1, 2", "Data of 4 bytes each."],
    ".int": [".int 1, 2", "Data of 4 bytes each."],
    ".quad": [".quad 1, name", "Data of 8 bytes each: numbers or addresses."],
    ".octa": [".octa 1", "Data of 16 bytes each."],
    ".float": [".float 2.5", "Floats of 4 bytes."],
    ".double": [".double 2.5", "Floats of 8 bytes."],
    ".ascii": ['.ascii "text\\n"', "The bytes of a text."],
    ".asciz": ['.asciz "text\\n"', "The bytes of a text and a 0 after it."],
    ".string": ['.string "text\\n"', "The same as `.asciz`."],
    ".skip": [".skip 64", "This many bytes of 0."],
    ".space": [".space 64", "This many bytes of 0."],
    ".zero": [".zero 64", "This many bytes of 0."],
    ".fill": [".fill 4, 8, 1", "4 times the number 1, in 8 bytes each."],
    ".align": [".align 16", "Fills up, so that the address of what follows is a multiple of this."],
    ".balign": [
      ".balign 16",
      "Fills up, so that the address of what follows is a multiple of this.",
    ],
    ".p2align": [".p2align 4", "Fills up to a multiple of 2 to this power."],
    ".set": [
      ".set name, 10",
      "Gives a number a name. `. - text` is the distance from the label `text` to here.",
    ],
    ".equ": [".equ name, 10", "The same as `.set`."],
    ".macro": [
      ".macro name a, b",
      "Begins a macro; `\\a` and `\\b` are its arguments. It goes up to `.endm`.",
    ],
    ".endm": [".endm", "Ends `.macro`."],
    ".rept": [".rept 4", "Repeats the lines up to `.endr`."],
    ".endr": [".endr", "Ends `.rept` or `.irp`."],
    ".irp": [".irp r, rax, rbx", "Repeats the lines up to `.endr` with `\\r` as each of these."],
    ".if": [".if n > 1", "The lines up to `.else` or `.endif` count only if this is not 0."],
    ".ifdef": [
      ".ifdef name",
      "The lines up to `.else` or `.endif` count only if the name is defined.",
    ],
    ".else": [".else", "The other lines of `.if`."],
    ".endif": [".endif", "Ends `.if`."],
    ".type": [".type name, @function", "What a label stands for; for debuggers."],
    ".size": [".size name, . - name", "How long what a label stands for is; for debuggers."],
    ".comm": [
      ".comm name, 8, 8",
      "Room for a name in `.bss`: its size, and of what its address is a multiple.",
    ],
    ".incbin": ['.incbin "file"', "Puts a file in here. There are no other files."],
    ".error": ['.error "text"', "Stops the assembler with this text."],
  },
};
