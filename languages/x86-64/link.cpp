// The second half of both assemblers of the x86-64 packages: an object file becomes a program, by
// LLVM's linking library (JITLink), at the addresses GNU ld gives a static program on Linux. What
// comes out is an executable file, where its sections and labels are, and each address that could
// not be filled in. Nothing here reads or changes an instruction.
#include "link.h"
#include "llvm/ADT/StringExtras.h"
#include "llvm/BinaryFormat/ELF.h"
#include "llvm/ExecutionEngine/JITLink/ELF_x86_64.h"
#include "llvm/ExecutionEngine/JITLink/JITLink.h"
#include "llvm/ExecutionEngine/JITLink/x86_64.h"
#include "llvm/Object/ELF.h"

using namespace llvm;
using namespace llvm::jitlink;
using orc::ExecutorAddr;
using orc::MemLifetime;
using orc::MemProt;

std::string quoted(StringRef Text) {
  std::string Out = "\"";
  for (char C : Text)
    if (C == '"' || C == '\\') (Out += '\\') += C;
    else if (static_cast<unsigned char>(C) < ' ') Out += "\\u00" + toHex(StringRef(&C, 1));
    else Out += C;
  return Out += '"';
}

namespace {
constexpr uint64_t Start = 0x400000, Page = 4096;
constexpr const char *Startup = ".startup";

bool may(MemProt Prot, MemProt What) { return (Prot & What) != MemProt::None; }

/// Lays the program out as ld does: code, what is only read, data, and last what is both data and
/// code; each on pages of its own, after a page with the file's header.
struct Memory : JITLinkMemoryManager {
  Linked &Out;
  explicit Memory(Linked &Out) : Out(Out) {}
  struct Done : InFlightAlloc {
    void abandon(OnAbandonedFunction F) override { F(Error::success()); }
    void finalize(OnFinalizedFunction F) override { F(FinalizedAlloc(ExecutorAddr(1))); }
  };
  static int rank(MemProt Prot) {
    return may(Prot, MemProt::Write) ? (may(Prot, MemProt::Exec) ? 3 : 2) : may(Prot, MemProt::Exec) ? 0 : 1;
  }
  void allocate(const JITLinkDylib *, LinkGraph &G, OnAllocatedFunction F) override {
    using namespace object;
    BasicLayout Layout(G);
    std::vector<std::pair<MemProt, BasicLayout::Segment *>> Segments;
    uint64_t Content = 0, All = 0;
    for (auto &[Group, Segment] : Layout.segments()) {
      Segments.push_back({Group.getMemProt(), &Segment});
      Content += Segment.ContentSize;
      All += Segment.ContentSize + Segment.ZeroFillSize + Segment.Alignment.value();
    }
    if (Content > MaxContent || All > MaxMemory)
      return F(make_error<StringError>("the program is too large", inconvertibleErrorCode()));
    llvm::sort(Segments, [](auto &A, auto &B) { return rank(A.first) < rank(B.first); });

    // The first segment is the file's header, which Linux shows a program too.
    std::vector<ELF64LE::Phdr> Headers;
    auto Add = [&](unsigned Flags, uint64_t Offset, uint64_t Address, uint64_t InFile, uint64_t InMemory) {
      ELF64LE::Phdr &H = Headers.emplace_back();
      H.p_type = ELF::PT_LOAD;
      H.p_flags = Flags;
      H.p_offset = Offset;
      H.p_vaddr = Address;
      H.p_paddr = Address;
      H.p_filesz = InFile;
      H.p_memsz = InMemory;
      H.p_align = Page;
    };
    uint64_t HeaderSize = sizeof(ELF64LE::Ehdr) + (Segments.size() + 1) * sizeof(ELF64LE::Phdr);
    Add(ELF::PF_R, 0, Start, HeaderSize, HeaderSize);
    uint64_t Address = Start + Page, Offset = Page;
    for (auto &[Prot, Segment] : Segments) {
      Address = alignTo(Address, std::max(Segment->Alignment, Align(Page)));
      Segment->Addr = ExecutorAddr(Address);
      uint64_t Size = Segment->ContentSize + Segment->ZeroFillSize;
      Add(ELF::PF_R | (may(Prot, MemProt::Write) ? ELF::PF_W : 0) | (may(Prot, MemProt::Exec) ? ELF::PF_X : 0),
          Offset, Address, Segment->ContentSize, Size);
      Address += Size;
      Offset = alignTo(Offset + Segment->ContentSize, Page);
    }
    Out.File.assign(Offset, 0);
    for (auto [I, Segment] : enumerate(Segments))
      Segment.second->WorkingMem = Out.File.data() + Headers[I + 1].p_offset;

    ELF64LE::Ehdr File = {};
    memcpy(File.e_ident, ELF::ElfMagic, 4);
    File.e_ident[ELF::EI_CLASS] = ELF::ELFCLASS64;
    File.e_ident[ELF::EI_DATA] = ELF::ELFDATA2LSB;
    File.e_ident[ELF::EI_VERSION] = ELF::EV_CURRENT;
    File.e_version = ELF::EV_CURRENT;
    File.e_type = ELF::ET_EXEC;
    File.e_machine = ELF::EM_X86_64;
    File.e_phoff = sizeof File;
    File.e_ehsize = sizeof File;
    File.e_phentsize = sizeof Headers[0];
    File.e_phnum = Headers.size();
    memcpy(Out.File.data(), &File, sizeof File);
    memcpy(Out.File.data() + sizeof File, Headers.data(), Headers.size() * sizeof Headers[0]);

    if (Error E = Layout.apply()) return F(std::move(E));
    F(std::make_unique<Done>());
  }
  void deallocate(std::vector<FinalizedAlloc> Allocs, OnDeallocatedFunction F) override {
    for (FinalizedAlloc &A : Allocs) A.release();
    F(Error::success());
  }
};

/// Whether a section is one that no program reads: notes for tools, and the object file's own.
bool isApart(StringRef Name) {
  return any_of(ArrayRef<StringRef>{".comment", ".debug", ".gnu", ".llvm", ".note", ".rela", ".shstrtab",
                                    ".stab", ".strtab", ".symtab"},
                [&](StringRef Prefix) { return Name.starts_with(Prefix); });
}

struct Context : JITLinkContext {
  Linked &Out;
  Memory Mem;
  /// The names that nothing defines.
  DenseSet<Symbol *> Missing;
  explicit Context(Linked &Out) : JITLinkContext(nullptr), Out(Out), Mem(Out) {}
  JITLinkMemoryManager &getMemoryManager() override { return Mem; }
  void notifyFailed(Error E) override { Out.Failures.push_back({toString(std::move(E)), {}}); }
  void lookup(const LookupMap &, std::unique_ptr<JITLinkAsyncLookupContinuation> Next) override {
    Next->run(AsyncLookupResult());
  }
  Error notifyResolved(LinkGraph &) override { return Error::success(); }
  void notifyFinalized(JITLinkMemoryManager::FinalizedAlloc A) override { A.release(); }
  bool shouldAddDefaultTargetPasses(const Triple &) const override { return false; }

  /// A program with `main` and no `_start` is one for the C library, which would call it so.
  static void addStartup(LinkGraph &G) {
    Symbol *Main = nullptr;
    for (Symbol *S : G.defined_symbols()) {
      if (!S->hasName()) continue;
      if (*S->getName() == "_start") return;
      if (*S->getName() == "main") Main = S;
    }
    if (!Main) return;
    static const uint8_t Code[] = {
        0x8b, 0x3c, 0x24,                   // mov edi, [rsp]
        0x48, 0x8d, 0x74, 0x24, 0x08,       // lea rsi, [rsp+8]
        0x48, 0x8d, 0x54, 0xfe, 0x08,       // lea rdx, [rsi+rdi*8+8]
        0x31, 0xed,                         // xor ebp, ebp
        0xe8, 0,    0,    0,    0,          // call main
        0x89, 0xc7,                         // mov edi, eax
        0xb8, 0x3c, 0,    0,    0,          // mov eax, 60
        0x0f, 0x05,                         // syscall
    };
    Section &S = G.createSection(Startup, MemProt::Read | MemProt::Exec);
    Block &B = G.createContentBlock(S, ArrayRef(reinterpret_cast<const char *>(Code), sizeof Code),
                                    ExecutorAddr(), 16, 0);
    B.addEdge(x86_64::BranchPCRel32, 16, *Main, 0);
    G.addDefinedSymbol(B, 0, "_start", sizeof Code, Linkage::Strong, Scope::Default, true, true);
  }

  Error modifyPassConfig(LinkGraph &, PassConfiguration &Passes) override {
    // Keep what nothing names, too.
    Passes.PrePrunePasses.push_back([](LinkGraph &G) {
      addStartup(G);
      for (Block *B : G.blocks()) G.addAnonymousSymbol(*B, 0, 0, false, true);
      return markAllSymbolsLive(G);
    });
    // The tables a program names with `@GOTPCREL` and `wrt ..gotpc`.
    Passes.PostPrunePasses.push_back([](LinkGraph &G) {
      x86_64::GOTTableManager GOT(G);
      x86_64::PLTTableManager PLT(G, GOT);
      // A jump to a number goes there, and not by a table.
      for (Block *B : G.blocks())
        for (Edge &E : B->edges())
          if (E.getKind() == x86_64::BranchPCRel32 && E.getTarget().isAbsolute()) E.setKind(x86_64::PCRel32);
      visitExistingEdges(G, GOT, PLT);
      return Error::success();
    });
    // Names that nothing defines get an address, to find each use of them below.
    Passes.PostAllocationPasses.push_back([this](LinkGraph &G) {
      Missing.insert(G.external_symbols().begin(), G.external_symbols().end());
      for (Symbol *S : Missing) G.makeAbsolute(*S, ExecutorAddr());
      return Error::success();
    });
    // Say every address that cannot be filled in, and link the rest.
    Passes.PreFixupPasses.push_back([this](LinkGraph &G) {
      for (Block *B : G.blocks()) {
        bool Apart = B->getSection().getMemLifetime() == MemLifetime::NoAlloc;
        if (!Apart) check(*B);
        if (B->isZeroFill()) continue;
        MutableArrayRef<char> Bytes = B->getMutableContent(G);
        for (auto E = B->edges().begin(); E != B->edges().end();) {
          if (!E->isRelocation()) {
            ++E;
            continue;
          }
          char *At = Bytes.data() + E->getOffset();
          char Before[8];
          size_t Size = std::min(sizeof Before, Bytes.size() - E->getOffset());
          memcpy(Before, At, Size);
          std::string Wrong = Missing.contains(&E->getTarget())
                                  ? "undefined symbol '" + (*E->getTarget().getName()).str() + "'"
                                  : toString(x86_64::applyFixup(G, *B, *E, nullptr));
          memcpy(At, Before, Size);
          if (Wrong.empty()) {
            ++E;
            continue;
          }
          if (!Apart) Out.Failures.push_back({Wrong, (B->getAddress() + E->getOffset()).getValue()});
          E = B->removeEdge(E);
        }
      }
      return Error::success();
    });
    Passes.PostFixupPasses.push_back([this](LinkGraph &G) {
      describe(G);
      return Error::success();
    });
    return Error::success();
  }

  void check(Block &B) {
    std::string Name = B.getSection().getName().str();
    bool First = Out.Base.try_emplace(Name, B.getAddress().getValue()).second;
    // The places of instructions go by their section's name. JITLink's own begin with `$`.
    if (!First && may(B.getSection().getMemProt(), MemProt::Exec) && Name != Startup && Name[0] != '$')
      Out.Failures.push_back({"two sections of code are called '" + Name + "'", {}});
  }

  void describe(LinkGraph &G) {
    std::string &Json = Out.Json;
    ListSeparator NextSection(","), NextLabel(",");
    Json += "\"sections\":[";
    for (Section &S : G.sections())
      for (Block *B : S.blocks()) {
        if (S.getMemLifetime() == MemLifetime::NoAlloc) {
          if (S.getName() == ".debug_line") Out.Lines.assign(B->getContent().data(), B->getSize());
          else if (B->getSize() > 0 && !isApart(S.getName()))
            Out.Failures.push_back({"section '" + S.getName().str() + "' is not in the memory", {}});
          continue;
        }
        (Json += StringRef(NextSection)) += "{\"name\":" + quoted(S.getName());
        Json += ",\"start\":" + std::to_string(B->getAddress().getValue());
        Json += ",\"size\":" + std::to_string(B->getSize());
        if (!B->isZeroFill()) Json += ",\"at\":" + std::to_string(B->getContent().data() - Out.File.data());
        if (may(S.getMemProt(), MemProt::Exec)) Json += ",\"code\":true";
        if (may(S.getMemProt(), MemProt::Write)) Json += ",\"writable\":true";
        Json += '}';
      }
    Json += "],\"labels\":[";
    uint64_t Entry = 0;
    for (Symbol *S : G.defined_symbols()) {
      if (!S->hasName() || S->getSection().getMemLifetime() == MemLifetime::NoAlloc) continue;
      uint64_t At = S->getAddress().getValue();
      if (*S->getName() == "_start") Entry = At;
      (Json += StringRef(NextLabel)) += '[' + quoted(*S->getName()) + ',' + std::to_string(At);
      Json += S->getScope() == Scope::Local ? ",false]" : ",true]";
    }
    Json += "],";
    // Without a start, ld takes that of the code.
    for (Section &S : G.sections())
      for (Block *B : S.blocks())
        if (!Entry && may(S.getMemProt(), MemProt::Exec) && B->getAddress().getValue() == Start + Page)
          Entry = Start + Page;
    reinterpret_cast<object::ELF64LE::Ehdr *>(Out.File.data())->e_entry = Entry;
    Json += "\"entry\":" + std::to_string(Entry) + ',';
  }
};

/// Says each relocation that JITLink does not know: it would name none of their places.
template <class T> bool known(const T &Type) {
  switch (Type) {
  case ELF::R_X86_64_NONE:
  case ELF::R_X86_64_PC8:
  case ELF::R_X86_64_PC16:
  case ELF::R_X86_64_PC32:
  case ELF::R_X86_64_PC64:
  case ELF::R_X86_64_8:
  case ELF::R_X86_64_16:
  case ELF::R_X86_64_32:
  case ELF::R_X86_64_32S:
  case ELF::R_X86_64_64:
  case ELF::R_X86_64_SIZE32:
  case ELF::R_X86_64_SIZE64:
  case ELF::R_X86_64_PLT32:
  case ELF::R_X86_64_GOTPCREL:
  case ELF::R_X86_64_GOTPCRELX:
  case ELF::R_X86_64_REX_GOTPCRELX:
    return true;
  }
  return false;
}
} // namespace

Linked link(MutableArrayRef<char> Object) {
  Linked Out;
  StringRef Bytes(Object.data(), Object.size());
  if (auto File = object::ELFFile<object::ELF64LE>::create(Bytes)) {
    auto Sections = File->sections();
    if (!Sections) consumeError(Sections.takeError());
    else
      for (uint64_t All = 0; auto &Section : *Sections) {
        if (Section.sh_flags & ELF::SHF_ALLOC) All += Section.sh_size;
        if (Section.sh_type == ELF::SHT_SYMTAB) {
          // The size of a name is a note for tools, but for a `.comm`. NASM gives `e: resb 0` one byte,
          // and JITLink refuses it at the end of a section.
          auto *Names = reinterpret_cast<object::ELF64LE::Sym *>(Object.data() + Section.sh_offset);
          for (size_t K = 0; K < Section.sh_size / sizeof *Names; ++K)
            if (Names[K].st_shndx == ELF::SHN_COMMON) All += Names[K].st_size;
            else Names[K].st_size = 0;
        }
        // JITLink keeps 32 bits of a size here.
        if (All > MaxMemory) {
          Out.Failures.push_back({"the program is too large", {}});
          return Out;
        }
        if (Section.sh_type == ELF::SHT_RELA) {
          auto Relocations = File->relas(Section);
          if (!Relocations) {
            consumeError(Relocations.takeError());
            continue;
          }
          for (auto &R : *Relocations)
            if (!known(R.getType(false))) {
              Out.Failures.push_back(
                  {"unsupported relocation " + File->getRelocationTypeName(R.getType(false)).str(), {}});
              return Out;
            }
        }
      }
  } else consumeError(File.takeError());

  auto Graph = createLinkGraphFromELFObject_x86_64(MemoryBufferRef(Bytes, "program"),
                                                   std::make_shared<orc::SymbolStringPool>());
  if (Graph) link_ELF_x86_64(std::move(*Graph), std::make_unique<Context>(Out));
  else Out.Failures.push_back({toString(Graph.takeError()), {}});
  return Out;
}
