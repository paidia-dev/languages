// The entry points of clingo.wasm, on clingo's own application class, as its browser build's
// `app/web/main.cc' is.
//
//   main      the `clingo' command. Beside the text the command prints, each answer set and each
//             bound goes to `Module.event' as JSON, and the statistics are printed between two
//             `channel' events.
//   pg_check  reads `program.lp' and grounds nothing: clingo's messages go to `Module.event'. A
//             #script is not run.
//
// One instance of the module serves one `main': clasp keeps its input stream in a static. pg_check
// may be called again and again.
//
// Two functions of the C library are defined here, where Emscripten's do nothing useful:
// `alarm', behind --time-limit, as no signal reaches a running module; the search looks at the
// clock instead. `getrusage', behind the CPU time, which would be 0.
#include <clingo/clingo_app.hh>
#include <clingo/scripts.hh>
#include <emscripten.h>
#include <luaclingo.h>
#include <signal.h>
#include <sys/resource.h>
#include <unistd.h>

using namespace Clasp;
using namespace Gringo;

EM_JS(void, pg_event, (char const *text, size_t length), { Module["event"](UTF8ToString(text, length)); })
// Whether enough text was printed: the answer sets after it are counted, not printed.
EM_JS(int, pg_full, (), { return Module["full"]() ? 1 : 0; })
// Lets what was printed go out: the thread has no pause until the run ends.
EM_JS(void, pg_tick, (), { Module["tick"](); })

namespace {

double const loaded = emscripten_get_now();
double deadline = 0;

void event(std::string const &json) { pg_event(json.data(), json.size()); }

void quote(std::string &out, char const *text) {
    out += '"';
    for (char const *c = text; *c; ++c) {
        auto u = static_cast<unsigned char>(*c);
        if (u == '"' || u == '\\') {
            out += '\\';
            out += *c;
        } else if (u < 0x20) {
            char code[8];
            snprintf(code, sizeof code, "\\u%04x", u);
            out += code;
        } else {
            out += *c;
        }
    }
    out += '"';
}

template <class V> void numbers(std::string &out, V const &values) {
    out += '[';
    for (auto it = values.begin(), ie = values.end(); it != ie; ++it) {
        if (it != values.begin()) { out += ','; }
        // As text: a cost may be past what a JSON number holds.
        out += '"' + std::to_string(*it) + '"';
    }
    out += ']';
}

// Follows a run beside the output that prints it, and reports each answer set as data.
class Reporter : public Cli::Output {
  public:
    // How many answer sets are sent whole. The better ones an optimisation finds all are.
    static constexpr uint64_t whole = 1000;

    Reporter() : Cli::Output(0), began_(emscripten_get_now()) {}
    void run(char const *, char const *, std::string const *, std::string const *) override {}
    void shutdown() override {}
    void printModel(OutputTable const &, Clasp::Model const &, PrintLevel) override {}
    void printSummary(ClaspFacade::Summary const &, bool) override {}
    void printStatistics(ClaspFacade::Summary const &, bool) override {}
    void startStep(ClaspFacade const &f) override {
        step_ = f.step() + 1;
        Cli::Output::startStep(f);
    }

    bool onModel(Solver const &s, Clasp::Model const &m) override {
        ++models_;
        std::string json = head("answer") + ",\"number\":" + std::to_string(m.num);
        if (m.consequences()) { json += m.type == Clasp::Model::Brave ? ",\"of\":\"brave\"" : ",\"of\":\"cautious\""; }
        if (m.opt) { json += ",\"optimal\":true"; }
        if (m.costs) {
            json += ",\"costs\":";
            numbers(json, *m.costs);
            priorities(json, m);
            auto const *minimizer = m.ctx ? m.ctx->minimizer() : nullptr;
            if (minimizer && minimizer->mode() == MinimizeMode_t::enumerate) { json += ",\"listed\":true"; }
        }
        if (models_ <= whole || m.costs || m.consequences()) {
            json += ",\"atoms\":[";
            atoms_ = &json;
            first_ = true;
            printWitness(s.outputTable(), m, 0);
            json += ']';
        }
        event(json + '}');
        return true;
    }

    bool onUnsat(Solver const &s, Clasp::Model const &m) override {
        if (m.ctx && m.ctx->optimize() && s.lower.active()) {
            std::string json = head("bound") + ",\"level\":" + std::to_string(s.lower.level) + ",\"bound\":\"" +
                               std::to_string(s.lower.bound) + "\"";
            priorities(json, m);
            event(json + '}');
        }
        return true;
    }

  protected:
    UPtr doPrint(OutPair const &out, UPtr data) override {
        if (!first_) { *atoms_ += ','; }
        first_ = false;
        if (out.first) {
            quote(*atoms_, out.first);
        } else {
            quote(*atoms_, ((out.second.sign() ? "-" : "") + std::to_string(out.second.var())).c_str());
        }
        return data;
    }

  private:
    std::string head(char const *type) const {
        char time[48];
        snprintf(time, sizeof time, ",\"ms\":%.0f,\"step\":%u", emscripten_get_now() - began_, step_);
        return std::string("{\"type\":\"") + type + "\"" + time;
    }
    static void priorities(std::string &json, Clasp::Model const &m) {
        auto const *minimizer = m.ctx ? m.ctx->minimizer() : nullptr;
        if (minimizer && !minimizer->prios.empty()) {
            json += ",\"priorities\":";
            numbers(json, minimizer->prios);
        }
    }

    double began_;
    uint32 step_ = 1;
    uint64_t models_ = 0;
    std::string *atoms_ = nullptr;
    bool first_ = true;
};

class App : public ClingoApp {
  protected:
    // clasp's own text, which leaves out statistics that only this package asked for.
    class Text : public Cli::TextOutput {
      public:
        Text(TextOptions const &o, bool const &silent)
            : TextOutput(o.verbosity, o.format, o.catAtom, o.ifs), silent_(silent) {}
        void printStatistics(ClaspFacade::Summary const &s, bool final) override {
            if (!silent_) { TextOutput::printStatistics(s, final); }
        }

      private:
        bool const &silent_;
    };
    Cli::Output *createTextOutput(TextOptions const &options) override {
        std::unique_ptr<Cli::Output> own(ClingoApp::createTextOutput(options));
        return own ? new Text(options, silent_) : nullptr;
    }

    void setup() override {
        // The statistics have an output of their own. With -V0, clasp takes the wish for them for a
        // wish to have its summary too.
        if (claspConfig_.context().stats == 0 && verbose() > 0 && claspAppOpts_.outf == Cli::ClaspAppOptions::out_def) {
            static_cast<ContextParams &>(claspConfig_).stats = 1;
            silent_ = true;
        }
        ClingoApp::setup();
        // The clock is looked at after some conflicts, and after each answer set.
        clasp_->ctx.setEventHandler(this, SharedContext::report_conflict);
    }

    void shutdown() override {
        ClingoApp::shutdown();
        if (!clasp_.get() || !out_.get()) { return; }
        auto const &result = clasp_->summary(true);
        std::string json = "{\"type\":\"end\",\"calls\":" + std::to_string(result.step + 1);
        json += std::string(",\"result\":\"") + (result.sat() ? "sat" : result.unsat() ? "unsat" : "unknown") + "\"";
        if (result.complete()) { json += ",\"complete\":true"; }
        if (result.optimum()) { json += ",\"optimum\":true"; }
        if (result.result.interrupted()) { json += ",\"interrupted\":true"; }
        // 0 asks for all answer sets.
        if (claspConfig_.solve.numModels != 0) { json += ",\"limited\":true"; }
        event(json + '}');
        if (claspConfig_.context().stats == 0) { return; }
        fflush(stdout);
        event("{\"type\":\"channel\",\"name\":\"statistics\"}");
        Cli::TextOutput text(1, Cli::TextOutput::format_asp);
        text.printStatistics(result, true);
        fflush(stdout);
        event("{\"type\":\"channel\"}");
    }

    void onEvent(Event const &ev) override {
        reporter_.onEvent(ev);
        ClingoApp::onEvent(ev);
        if (event_cast<NewConflictEvent>(ev) && ++conflicts_ % 64 == 0) { look(); }
    }
    bool onModel(Solver const &s, Clasp::Model const &m) override {
        if (out_.get() && !cut_ && out_->modelQ() == Cli::Output::print_all && (++printed_ > Reporter::whole || pg_full())) {
            // As with --quiet=1: the last one is printed at the end.
            cut_ = true;
            fflush(stdout);
            event("{\"type\":\"cut\",\"printed\":" + std::to_string(printed_ - 1) + "}");
            out_->setModelQuiet(Cli::Output::print_best);
        }
        bool more = ClingoApp::onModel(s, m);
        reporter_.onModel(s, m);
        look();
        return more;
    }
    bool onUnsat(Solver const &s, Clasp::Model const &m) override {
        reporter_.onUnsat(s, m);
        return ClingoApp::onUnsat(s, m);
    }

  private:
    void look() {
        pg_tick();
        if (deadline > 0 && emscripten_get_now() > deadline) {
            deadline = 0;
            // Prints the summary and leaves the program, as the signal does.
            processSignal(SIGALRM);
        }
    }

    Reporter reporter_;
    bool silent_ = false;
    bool cut_ = false;
    uint64_t printed_ = 0;
    uint64_t conflicts_ = 0;
};

// Stands for the scripts of a program that is only read.
class NoScript : public Script {
  public:
    bool callable(String) override { return false; }
    SymVec call(Location const &, String, SymSpan, Logger &) override { return {}; }
    void exec(String, Location, String) override {}
    void main(Control &) override {}
    char const *version() override { return "none"; }
};

} // namespace

extern "C" {

unsigned alarm(unsigned seconds) {
    deadline = seconds == 0 ? 0 : emscripten_get_now() + seconds * 1000.0;
    if (seconds > 0) { event("{\"type\":\"limit\",\"seconds\":" + std::to_string(seconds) + "}"); }
    return 0;
}

int getrusage(int, struct rusage *usage) {
    *usage = {};
    double ms = emscripten_get_now() - loaded;
    usage->ru_utime.tv_sec = static_cast<time_t>(ms / 1000);
    usage->ru_utime.tv_usec = static_cast<suseconds_t>((ms - 1000.0 * static_cast<double>(usage->ru_utime.tv_sec)) * 1000);
    return 0;
}

EMSCRIPTEN_KEEPALIVE void pg_check() {
    auto message = [](Warnings code, char const *text) {
        std::string json = std::string("{\"type\":\"message\",\"info\":") +
                           (code == Warnings::RuntimeError ? "false" : "true") + ",\"text\":";
        quote(json, text);
        event(json + '}');
    };
    try {
        Scripts scripts;
        scripts.registerScript("lua", std::make_shared<NoScript>());
        Cli::ClaspCliConfig config;
        ClingoControl control(scripts, false, nullptr, config, nullptr, nullptr, message, 200);
        ClingoOptions options;
        options.outputFormat = Output::OutputFormat::TEXT;
        control.parse({"program.lp"}, options, nullptr, false);
        // What ClingoControl::ground does before it grounds.
        control.prg_.rewrite(control.defs_, control.logger_);
        control.prg_.check(control.logger_);
        if (!control.logger_.hasError()) {
            control.prg_.toGround({Sig("base", 0, false)}, control.out_->data, control.logger_);
        }
    } catch (GringoError const &e) {
        message(Warnings::RuntimeError, e.what());
    } catch (std::exception const &) {
        // The messages were given.
    }
}
}

int main(int argc, char **argv) {
    clingo_register_lua_(nullptr);
    App app;
    int status = app.main(argc, argv);
    fflush(stdout);
    fflush(stderr);
    return status;
}
