/**
 * The instructions that run here, by LLVM's names of their forms: a list of what
 * ASim is known to do right, so any other is refused when the text is assembled.
 *
 * Made by machine, not by hand (reference.py says how): up to 300 random words
 * of every form that LLVM 23.1.6 knows for a plain processor were run by ASim,
 * as patched here, and by the emulator Unicorn 2.1.4, and the registers, the
 * flags, the program counter and the memory compared. The forms below differed
 * nowhere. reference.jsonl keeps a part of it for the checks. ASim decodes many
 * forms more, atomics and prefetches among them, as another instruction: they
 * are what this list is for.
 */
const RAN = `
ADCSWr ADCSXr ADCWr ADCXr ADDSWri ADDSWrs ADDSWrx ADDSXri ADDSXrs ADDSXrx ADDSXrx64 ADDWri
ADDWrs ADDWrx ADDXri ADDXrs ADDXrx ADDXrx64 ADR ADRP ANDSWri ANDSWrs ANDSXri ANDSXrs ANDWri
ANDWrs ANDXri ANDXrs ASRVWr ASRVXr B BFMWri BFMXri BICSWrs BICSXrs BICWrs BICXrs BL BLR BR
Bcc CBNZW CBNZX CBZW CBZX CCMNWi CCMNWr CCMNXi CCMNXr CCMPWi CCMPWr CCMPXi CCMPXr CLSWr
CLSXr CLZWr CLZXr CSELWr CSELXr CSINCWr CSINCXr CSINVWr CSINVXr CSNEGWr CSNEGXr EONWrs
EONXrs EORWri EORWrs EORXri EORXrs EXTRWrri EXTRXrri LDPSWi LDPSWpost LDPSWpre LDPWi
LDPWpost LDPWpre LDPXi LDPXpost LDPXpre LDRBBpost LDRBBpre LDRBBroW LDRBBroX LDRBBui
LDRHHpost LDRHHpre LDRHHroW LDRHHroX LDRHHui LDRSBWpost LDRSBWpre LDRSBWroW LDRSBWroX
LDRSBWui LDRSBXpost LDRSBXpre LDRSBXroW LDRSBXroX LDRSBXui LDRSHWpost LDRSHWpre LDRSHWroW
LDRSHWroX LDRSHWui LDRSHXpost LDRSHXpre LDRSHXroW LDRSHXroX LDRSHXui LDRSWl LDRSWpost
LDRSWpre LDRSWroW LDRSWroX LDRSWui LDRWl LDRWpost LDRWpre LDRWroW LDRWroX LDRWui LDRXl
LDRXpost LDRXpre LDRXroW LDRXroX LDRXui LDURBBi LDURHHi LDURSBWi LDURSBXi LDURSHWi LDURSHXi
LDURSWi LDURWi LDURXi LSLVWr LSLVXr LSRVWr LSRVXr MADDWrrr MADDXrrr MOVKWi MOVKXi MOVNWi
MOVNXi MOVZWi MOVZXi MSUBWrrr MSUBXrrr NOP ORNWrs ORNXrs ORRWri ORRWrs ORRXri ORRXrs RBITWr
RBITXr RET REV16Wr REV16Xr REV32Xr REVWr REVXr RORVWr RORVXr SBCSWr SBCSXr SBCWr SBCXr
SBFMWri SBFMXri SDIVWr SDIVXr SMADDLrrr SMSUBLrrr SMULHrr STPWi STPWpost STPWpre STPXi
STPXpost STPXpre STRBBpost STRBBpre STRBBroW STRBBroX STRBBui STRHHpost STRHHpre STRHHroW
STRHHroX STRHHui STRWpost STRWpre STRWroW STRWroX STRWui STRXpost STRXpre STRXroW STRXroX
STRXui STURBBi STURHHi STURWi STURXi SUBSWri SUBSWrs SUBSWrx SUBSXri SUBSXrs SUBSXrx
SUBSXrx64 SUBWri SUBWrs SUBWrx SUBXri SUBXrs SUBXrx SUBXrx64 TBNZW TBNZX TBZW TBZX
UBFMWri UBFMXri UDIVWr UDIVXr UMADDLrrr UMSUBLrrr UMULHrr
`;

/**
 * And those with an effect of their own here (machine.ts): the ends of a program,
 * the calls of Linux, and the system registers `nzcv` (55824), console (32769)
 * and cycles (32771), the last two ASim's own.
 */
const SYSTEM = [
  "HLT",
  "BRK",
  "SVC",
  "MRS 55824",
  "MSR 55824",
  "MRS 32769",
  "MSR 32769",
  "MRS 32771",
];

export const FORMS: ReadonlySet<string> = new Set([...RAN.trim().split(/\s+/), ...SYSTEM]);
