// What Nix's evaluator refers to and a page does not have: a disk's store, builders, other programs,
// Git, and the network. Each says so in an error when an evaluation needs it. The rest of
// Nix's sources is compiled as it is (modules/languages/_nix/library.nix lists it).
#include "nix/fetchers/cache.hh"
#include "nix/fetchers/fetch-settings.hh"
#include "nix/fetchers/git-utils.hh"
#include "nix/fetchers/tarball.hh"
#include "nix/main/loggers.hh"
#include "nix/store/build.hh"
#include "nix/store/build/derivation-builder.hh"
#include "nix/store/build/worker.hh"
#include "nix/store/dummy-store.hh"
#include "nix/store/filetransfer.hh"
#include "nix/store/gc-store.hh"
#include "nix/store/globals.hh"
#include "nix/store/local-store.hh"
#include "nix/store/log-store.hh"
#include "nix/store/pathlocks.hh"
#include "nix/store/store-open.hh"
#include "nix/store/store-registration.hh"
#include "nix/util/callback.hh"
#include "nix/util/merkle-files.hh"
#include "nix/util/processes.hh"
#include "nix/util/tarfile.hh"

#include <ranges>

// Libraries Nix sets up at its start and does not use here.
extern "C" {
int sodium_init()
{
    return 0;
}
int curl_global_init(long)
{
    return 0;
}
int OPENSSL_init_crypto(uint64_t, const void *)
{
    return 1;
}
}

namespace nix {

// Where the compiler puts the tables of these classes: their own files are not compiled.
void LocalSettings::anchor() {}
void GCSettings::anchor() {}
void WorkerSettings::anchor() {}
void GcStore::anchor() {}
void LogStore::anchor() {}
void FileTransferError::anchor() {}

void setLogFormat(const std::string &) {}
void initPlugins() {}

// One evaluation is alone with its files.
PathLocks::PathLocks(const std::set<std::filesystem::path> &, const std::string &) {}
PathLocks::~PathLocks() {}
void PathLocks::setDeletion(bool) {}

// The store in memory is the only one.
Implementations::Map & Implementations::registered()
{
    static Map registered;
    return registered;
}

ref<StoreConfig> resolveStoreConfig(StoreReference && uri)
{
    auto * specified = std::get_if<StoreReference::Specified>(&uri.variant);
    if (!specified || specified->scheme != "dummy")
        throw Error("a page has no store but the one in its memory");
    auto config = make_ref<DummyStoreConfig>(uri.params);
    config->warnUnknownSettings();
    return config;
}

ref<Store> openStore(StoreReference && uri)
{
    auto store = resolveStoreConfig(std::move(uri))->openStore();
    store->init();
    return store;
}

ref<Store> openStore()
{
    return openStore(StoreReference{settings.storeUri.get()});
}

std::list<ref<Store>> getDefaultSubstituters()
{
    return {};
}

Pid spawnProgram(const SpawnOptions & options, std::span<const FdRedirection>)
{
    throw Error("cannot run '%s': a page runs no other program", options.program.string());
}

Pid::~Pid() {}

Pid::operator bool() const noexcept
{
    return false;
}

int Pid::wait(bool)
{
    return 0;
}

bool statusOk(int status)
{
    return status == 0;
}

std::string statusToString(int)
{
    return "";
}

namespace {

[[noreturn]] void noBuild()
{
    throw Error("a page cannot build a derivation");
}

[[noreturn]] void noGit()
{
    throw Error("a page has no Git");
}

[[noreturn]] void noNetwork(const FileTransferRequest & request)
{
    throw Error("cannot fetch '%s': a page has no network", request.uri);
}

// The fetchers only pass it on to the functions below.
struct NoTransfer : FileTransfer
{
    ItemHandle enqueueFileTransfer(const FileTransferRequest & request, Callback<FileTransferResult>) override
    {
        noNetwork(request);
    }

    void unpauseTransfer(ItemHandle) override {}
};

} // namespace

void LocalBuilder::buildPaths(const std::vector<DerivedPath> &, BuildMode)
{
    noBuild();
}

std::vector<KeyedBuildResult> LocalBuilder::buildPathsWithResults(const std::vector<DerivedPath> &, BuildMode)
{
    noBuild();
}

BuildResult LocalBuilder::buildDerivation(const StorePath &, const BasicDerivation &, BuildMode)
{
    noBuild();
}

void LocalBuilder::ensurePath(const StorePath & path)
{
    if (!store->isValidPath(path))
        throw Error("path '%s' is not in the store of this page", store->printStorePath(path));
}

void LocalBuilder::repairPath(const StorePath &)
{
    noBuild();
}

ref<GitRepo> GitRepo::openRepo(const std::filesystem::path &, Options)
{
    noGit();
}

GitRepo::WorkdirInfo GitRepo::getCachedWorkdirInfo(const std::filesystem::path &)
{
    noGit();
}

void GitRepo::invalidateWorkdirInfoCache() {}

ref<GitRepoPool> GitRepoPool::create(const std::filesystem::path &, GitRepo::Options)
{
    noGit();
}

// The rules of `git check-ref-format', which Nix asks libgit2 for.
bool isLegalRefName(const std::string & name)
{
    if (name.empty() || name == "@" || name.back() == '.' || name.contains("..") || name.contains("@{"))
        return false;
    for (unsigned char c : name)
        if (c <= ' ' || c == '\177' || std::string_view("~^:?*[\\").contains(c))
            return false;
    if (name.front() == '-' && !name.contains('/'))
        return false;
    for (auto part : std::views::split(name, '/')) {
        std::string_view s{part};
        if (s.empty() || s.front() == '.' || s.ends_with(".lock"))
            return false;
    }
    return true;
}

FileTransfer::~FileTransfer() {}

ref<FileTransfer> getFileTransfer()
{
    return make_ref<NoTransfer>();
}

FileTransferResult FileTransfer::download(const FileTransferRequest & request)
{
    noNetwork(request);
}

void FileTransfer::download(FileTransferRequest && request, Sink &, std::function<void(FileTransferResult)>)
{
    noNetwork(request);
}

// An archive comes from a transfer, which fails when it is read.
TarArchive::TarArchive(Source & source, bool, std::optional<CompressionAlgo>)
{
    source.drain();
    throw Error("a page cannot unpack an archive");
}

TarArchive::TarArchive(const std::filesystem::path & path)
{
    throw Error("cannot unpack '%s': a page cannot unpack an archive", path.string());
}

TarArchive::~TarArchive() {}
TarSink::~TarSink() {}

time_t unpackTarfileToSink(TarArchive &, TarSink &)
{
    return 0;
}

} // namespace nix

namespace nix::fetchers {

namespace {

// Nothing is kept from one evaluation to the next.
struct NoCache : Cache
{
    void upsert(const Key &, const Attrs &) override {}

    std::optional<Attrs> lookup(const Key &) override
    {
        return {};
    }

    std::optional<Attrs> lookupWithTTL(const Key &) override
    {
        return {};
    }

    std::optional<Result> lookupExpired(const Key &) override
    {
        return {};
    }

    void upsert(Key, Store &, Attrs, const StorePath &) override {}

    std::optional<ResultWithStorePath> lookupStorePath(Key, Store &) override
    {
        return {};
    }

    std::optional<ResultWithStorePath> lookupStorePathWithTTL(Key, Store &) override
    {
        return {};
    }
};

} // namespace

void Cache::anchor() {}

ref<GitRepo> Settings::getTarballCache() const
{
    noGit();
}

ref<GitRepoPool> Settings::getTarballWriterPool() const
{
    noGit();
}

ref<Cache> Settings::getCache() const
{
    return make_ref<NoCache>();
}

} // namespace nix::fetchers

namespace nlohmann {

nix::ExternalBuilder adl_serializer<nix::ExternalBuilder>::from_json(const json &)
{
    throw nix::UsageError("a page has no builders");
}

void adl_serializer<nix::ExternalBuilder>::to_json(json &, const nix::ExternalBuilder &) {}

} // namespace nlohmann
