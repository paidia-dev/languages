// The entry point of nix.wasm: Nix's own evaluator (libnixexpr) under a command that takes the
// arguments of `nix-instantiate --eval' and prints what it prints.
//
// Without `--eval' or an option that says in which form (--json, --xml, --raw), the value is
// evaluated in full and printed by Nix's printer for `nix eval', which names a derivation by its
// path; a value longer than a line is laid out as `nix repl' does it. An error in it is thrown, as
// with `nix-instantiate --strict'.
//
// Beside the text, `Module.event' gets as JSON: where an error or a warning is, the value as
// `nix eval --json' prints it, and the derivations in it as `nix derivation show' prints them. These
// come after the text, and what they evaluate again says nothing a second time.
//
// One instance of the module serves one `main'.
#include "nix/expr/attr-path.hh"
#include "nix/expr/deeper.hh"
#include "nix/expr/eval-error.hh"
#include "nix/expr/eval-gc.hh"
#include "nix/expr/eval-inline.hh"
#include "nix/expr/eval-settings.hh"
#include "nix/expr/eval.hh"
#include "nix/expr/get-drvs.hh"
#include "nix/expr/print-ambiguous.hh"
#include "nix/expr/print.hh"
#include "nix/expr/value-to-json.hh"
#include "nix/expr/value-to-xml.hh"
#include "nix/fetchers/fetch-settings.hh"
#include "nix/flake/settings.hh"
#include "nix/main/common-args.hh"
#include "nix/store/derivations.hh"
#include "nix/store/globals.hh"
#include "nix/store/store-open.hh"
#include "nix/util/args/root.hh"
#include "nix/util/config-global.hh"
#include "nix/util/exit.hh"
#include "nix/util/finally.hh"
#include "nix/util/logging.hh"
#include "nix/util/terminal.hh"

#include <emscripten.h>
#include <emscripten/stack.h>
#include <iostream>
#include <nlohmann/json.hpp>

using namespace nix;
using nlohmann::json;
using Work = void (*)(void *);

EM_JS(void, pg_event, (char const * text), { Module["event"](UTF8ToString(text)); })
// The first `await' leaves the present stack as it is, and ends the calls of JavaScript that led here:
// the new stack begins below none, else those calls would fill the worker's own stack in their turn.
EM_ASYNC_JS(void, pg_new_stack, (Work work, void * what), {
    await null;
    await Module["_pg_continue"](work, what);
})
// Whether the engine can give a new stack (evaluator.ts).
EM_JS(bool, pg_has_stacks, (), { return Module["stacks"]; })

extern "C" EMSCRIPTEN_KEEPALIVE void pg_continue(Work work, void * what)
{
    work(what);
}

namespace {

/** The width of a line, past which a value is laid out over several. */
constexpr size_t LINE = 80;

/**
 * So many bytes of the module's own stack may be used before the work goes on upon a new stack of
 * the engine's. The engine's cannot be measured, and grows with the module's: of the kinds of
 * recursion Nix has, WebKit takes the least, which overflows after some 100 kB.
 */
size_t share = 32 << 10;
/** Where the module's stack was when the engine's present one began. */
uintptr_t began;

fetchers::Settings fetchSettings;
GlobalConfig::Register rFetchSettings(&fetchSettings);
EvalSettings evalSettings{settings.readOnlyMode};
GlobalConfig::Register rEvalSettings(&evalSettings);
flake::Settings flakeSettings;
GlobalConfig::Register rFlakeSettings(&flakeSettings);

void event(const json & what)
{
    pg_event(what.dump(-1, ' ', false, json::error_handler_t::replace).c_str());
}

/** The options of `nix-instantiate' that say what is evaluated and how it is printed. */
struct Options : MixCommonArgs, RootArgs
{
    enum class Form { value, raw, xml, json };

    Strings files;
    std::string attrPath;
    LookupPath lookupPath;
    /** By name: an expression or a string. */
    std::map<std::string, std::pair<bool, std::string>> autoArgs;
    Form form = Form::value;
    bool fromStdin = false, fromArgs = false, evalOnly = false, parseOnly = false, strict = false, location = true,
         readWrite = false;

    Options()
        : MixCommonArgs("nix-instantiate")
    {
        flag("expr", 'E', fromArgs);
        flag("eval", 0, evalOnly);
        flag("eval-only", 0, evalOnly);
        flag("parse", 0, parseOnly);
        flag("parse-only", 0, parseOnly);
        flag("strict", 0, strict);
        flag("read-write-mode", 0, readWrite);
        flag("raw", 0, form, Form::raw);
        flag("xml", 0, form, Form::xml);
        flag("json", 0, form, Form::json);
        flag("no-location", 0, location, false);
        addFlag({.longName = "impure", .description = "", .handler = {[]() { evalSettings.pureEval = false; }}});
        addFlag({.longName = "attr", .shortName = 'A', .description = "", .labels = {"path"}, .handler = {&attrPath}});
        addFlag(
            {.longName = "include",
             .shortName = 'I',
             .description = "",
             .labels = {"path"},
             .handler = {[&](std::string s) { lookupPath.elements.emplace_back(LookupPath::Elem::parse(s)); }}});
        addFlag(
            {.longName = "arg", .description = "", .labels = {"name", "expr"}, .handler = {[&](std::string n, std::string e) {
                 autoArgs.insert_or_assign(n, std::pair{true, e});
             }}});
        addFlag(
            {.longName = "argstr",
             .description = "",
             .labels = {"name", "string"},
             .handler = {[&](std::string n, std::string s) { autoArgs.insert_or_assign(n, std::pair{false, s}); }}});
        addFlag(
            {.longName = "arg-from-file",
             .description = "",
             .labels = {"name", "path"},
             .handler = {[&](std::string n, std::string path) {
                 autoArgs.insert_or_assign(n, std::pair{false, readFile(path)});
             }}});
        addFlag(
            {.longName = "arg-from-stdin",
             .description = "",
             .labels = {"name"},
             .handler = {[&](std::string n) { autoArgs.insert_or_assign(n, std::pair{false, readFile(STDIN_FILENO)}); }}});
        expectArgs({.label = "files", .handler = {[&](std::vector<std::string> args) {
                        files.insert(files.end(), args.begin(), args.end());
                    }}});
    }

    template<typename T>
    void flag(std::string name, char shortName, T & to, T value = T(true))
    {
        addFlag({.longName = name, .shortName = shortName, .description = "", .handler = {&to, value}});
    }

    bool processFlag(Strings::iterator & pos, Strings::iterator end) override
    {
        if (*pos != "-")
            return MixCommonArgs::processFlag(pos, end);
        fromStdin = true;
        ++pos;
        return true;
    }

    void initialFlagsProcessed() override
    {
        globalConfig.reapplyUnknownSettings();
        globalConfig.warnUnknownSettings();
    }

    const Bindings & bindings(EvalState & state) const
    {
        auto all = state.buildBindings(autoArgs.size());
        for (auto & [name, arg] : autoArgs) {
            auto v = state.allocValue();
            if (arg.first)
                state.mkThunk_(*v, state.parseExprFromString(arg.second, state.rootPath(".")));
            else
                v->mkString(arg.second, state.mem);
            all.insert(state.symbols.create(name), v);
        }
        return *all.finish();
    }
};

/** Prints a value on one line, or, where that is too long, as `nix repl' lays it out. */
void show(EvalState & state, Value & v)
{
    PrintOptions options{.force = true, .derivationPaths = true, .errors = ErrorPrintBehavior::Throw};
    std::ostringstream line;
    printValue(state, line, v, options);
    if (line.view().size() > LINE)
        options.prettyIndent = 2;
    options.ansiColors = shouldANSI(StandardOutputStream::Stdout);
    printValue(state, std::cout, v, options);
    std::cout << std::endl;
}

/** Nix's logger, which also reports where a warning or an error is. */
struct Log : Logger
{
    std::unique_ptr<Logger> to = makeSimpleLogger(true);
    bool quiet = false;

    void log(Verbosity level, std::string_view s) noexcept override
    {
        if (!quiet)
            to->log(level, s);
    }

    void logEI(const ErrorInfo & info) noexcept override
    {
        if (quiet)
            return;
        to->logEI(info);
        // Its own place, then those of its trace, the innermost first.
        auto at = json::array();
        auto add = [&](const std::shared_ptr<const Pos> & pos) {
            if (!pos || !*pos)
                return;
            if (auto path = pos->getSourcePath())
                at.push_back({{"path", path->path.abs()}, {"line", pos->line}, {"column", pos->column}});
        };
        add(info.pos);
        for (auto trace = info.traces.rbegin(); trace != info.traces.rend(); ++trace)
            add(trace->pos);
        event(
            {{"type", info.level == lvlWarn ? "warning" : "error"},
             {"message", filterANSIEscapes(info.msg.str(), true)},
             {"at", at}});
    }
};

/** Reports what `make' gives, as JSON text, or why it fails. */
void part(const char * type, std::function<json()> make)
{
    auto & log = dynamic_cast<Log &>(*logger);
    log.quiet = true;
    Finally loud([&]() { log.quiet = false; });
    json said{{"type", type}};
    try {
        said["text"] = make().dump(2);
    } catch (BaseError & e) {
        std::ostringstream text;
        showErrorInfo(text, e.info(), loggerSettings.showTrace.get());
        said["error"] = filterANSIEscapes(text.str(), true);
    } catch (json::exception & e) {
        said["error"] = e.what();
    }
    event(said);
}

void evaluate(EvalState & state, Expr * e, const Options & options)
{
    auto & autoArgs = options.bindings(state);
    Value root;
    state.eval(e, root);
    Value & v(*findAlongAttrPath(state, options.attrPath, autoArgs, root).first);
    state.forceValue(v, v.determinePos(noPos));
    Value res;
    if (autoArgs.empty())
        res = v;
    else
        state.autoCallFunction(autoArgs, v, res);

    bool strict = options.strict || !options.evalOnly;
    NixStringContext context;
    switch (options.form) {
    case Options::Form::raw:
        std::cout << *state.coerceToString(noPos, res, context, "while generating the nix-instantiate output");
        break;
    case Options::Form::xml:
        printValueAsXML(state, strict, options.location, res, std::cout, context, noPos);
        break;
    case Options::Form::json:
        printValueAsJSON(state, strict, res, v.determinePos(noPos), std::cout, context);
        std::cout << std::endl;
        break;
    case Options::Form::value:
        if (strict)
            state.forceValueDeep(res);
        if (options.evalOnly) {
            std::set<const void *> seen;
            printAmbiguous(state, res, std::cout, &seen, &context);
            std::cout << std::endl;
        } else
            show(state, res);
    }
    std::cout.flush();

    part("json", [&]() { return printValueAsJSON(state, true, res, v.determinePos(noPos), context); });
    part("derivations", [&]() {
        PackageInfos found;
        getDerivations(state, res, "", autoArgs, found, false);
        auto all = json::object();
        for (auto & i : found) {
            auto path = i.requireDrvPath();
            all[path.to_string()] = state.store->readDerivation(path);
        }
        return json{{"version", expectedJsonVersionDerivation}, {"derivations", all}};
    });
}

/** The file an argument names: a path, or `<nixpkgs/lib>'. */
SourcePath lookupFile(EvalState & state, const std::string & s)
{
    if (s.size() > 2 && s.front() == '<' && s.back() == '>')
        return state.findFile(s.substr(1, s.size() - 2));
    return state.rootPath(absPath(s).string());
}

int run(int argc, char ** argv)
{
    initLibStore(false);
    initGC();
    // The store is in memory: it has what the evaluation writes there.
    settings.storeUri = StoreReference::parse("dummy://?read-only=false");
    evalSettings.enableImportFromDerivation.setDefault(false);
    flakeSettings.configureEvalSettings(evalSettings);

    Options options;
    options.parseCmdline(argvToStrings(argc, argv));
    settings.readOnlyMode = options.evalOnly && !options.readWrite;

    auto store = openStore();
    EvalState state(options.lookupPath, store, fetchSettings, evalSettings, store);
    auto each = [&](Expr * e) {
        if (options.parseOnly) {
            e->show(state.symbols, std::cout);
            std::cout << std::endl;
        } else
            evaluate(state, e, options);
    };
    if (options.fromStdin)
        each(state.parseStdin());
    else if (options.files.empty())
        options.files.push_back("./default.nix");
    for (auto & i : options.files)
        each(
            options.fromArgs ? state.parseExprFromString(i, state.rootPath("."))
                             : state.parseExprFromFile(resolveExprPath(lookupFile(state, i))));
    return 0;
}

} // namespace

bool nix::stackIsShort()
{
    return began - emscripten_stack_get_current() > share;
}

void nix::onNewStack(Work work, void * what)
{
    // As Nix says it where the system ends its stack.
    if (emscripten_stack_get_free() < 1 << 20)
        throw Error("stack overflow (possible infinite recursion)");
    struct Back
    {
        uintptr_t to;
        ~Back()
        {
            began = to;
        }
    } back{began};
    began = emscripten_stack_get_current();
    pg_new_stack(work, what);
}

int main(int argc, char ** argv)
{
    began = emscripten_stack_get_current();
    if (!pg_has_stacks())
        share = SIZE_MAX;
    try {
        logger = new Log;
        return run(argc, argv);
    } catch (BaseError & e) {
        std::cout.flush();
        logError(e.info());
        return e.info().status;
    } catch (std::bad_alloc &) {
        printError("error: out of memory");
    } catch (std::exception & e) {
        printError("error: %s", e.what());
    }
    return 1;
}
