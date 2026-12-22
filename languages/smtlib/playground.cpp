// Z3 as the SMT-LIB workers use it (engine.ts): one command context at a time,
// fed a piece of the script at a time, as Z3's own shell feeds its context a
// file. Built with Z3's own headers by modules/languages/smtlib.nix.
//
//   pg_open(check)   a fresh context; with `check` nothing is solved
//   pg_eval(...)     reads and runs the commands of a piece of text
//   pg_reason, pg_enabled, pg_symbol, pg_names   what the context knows
//
// Answers go to the import `playground.write`: stream 1 is what Z3 prints, stream 2
// its diagnostics: each error as `Z3(line, column): ERROR: message`, the form of its
// option `error_for_visual_studio`, with the message unescaped, and its warnings. What
// a script sends to Z3's standard output or error (`:regular-output-channel`) is
// written through WASI, and engine.ts prints it too.
//
// Z3 ends the process when it runs out of memory; the module then traps and
// engine.ts starts another instance.
#include <algorithm>
#include <climits>
#include <cstdio>
#include <iostream>
#include <sstream>
#include <streambuf>
#include <string>
#include <vector>

#include "ast/ast_smt2_pp.h"
#include "cmd_context/cmd_context.h"
#include "cmd_context/extra_cmds/proof_cmds.h"
#include "muz/fp/dl_cmds.h"
#include "opt/opt_cmds.h"
#include "parsers/smt2/smt2parser.h"
#include "smt/smt2_extra_cmds.h"
#include "solver/solver.h"
#include "util/env_params.h"
#include "util/event_handler.h"
#include "util/gparams.h"
#include "util/memory_manager.h"
#include "util/scoped_timer.h"
#include "util/z3_version.h"

#define EXPORT(name) extern "C" __attribute__((export_name(#name)))

extern "C" __attribute__((import_module("playground"), import_name("write"))) void
playground_write(int stream, char const* text, size_t length);

namespace {

// Z3's memory: past the first bound a search gives up and answers `unknown`,
// past the second Z3 ends. The module's own memory (MAXIMUM_MEMORY) is above both.
char const* const SEARCH_MEGABYTES = "512";
char const* const MEMORY_MEGABYTES = "960";

// Hands what is written to the host in large pieces: `std::endl` does not flush.
class host_buffer : public std::streambuf {
    int m_stream;
    std::string m_text;

    int overflow(int c) override {
        if (c != EOF) {
            m_text.push_back(static_cast<char>(c));
            if (m_text.size() >= 1 << 16) flush();
        }
        return c;
    }
    std::streamsize xsputn(char const* s, std::streamsize n) override {
        m_text.append(s, static_cast<size_t>(n));
        if (m_text.size() >= 1 << 16) flush();
        return n;
    }

public:
    explicit host_buffer(int stream) : m_stream(stream) {}
    void flush() {
        if (!m_text.empty()) playground_write(m_stream, m_text.data(), m_text.size());
        m_text.clear();
    }
};

host_buffer g_regular_buffer(1), g_diagnostic_buffer(2);
std::ostream g_regular(&g_regular_buffer), g_diagnostic(&g_diagnostic_buffer);

// The fields and the records of a text that engine.ts reads.
char const FIELD = '\x1f', RECORD = '\x1e';

// A command context that tells what it knows.
class context : public cmd_context {
    void record(std::ostream& out, char const* kind, symbol const& name, unsigned arity,
                sort* const* domain, sort* range) {
        out << kind << FIELD << name << FIELD;
        for (unsigned i = 0; i < arity; ++i) {
            if (i > 0) out << ' ';
            display(out, domain[i]);
        }
        out << FIELD;
        display(out, range);
        out << RECORD;
    }

public:
    // What `name` is now: one record per declaration, `function|name|domain|range`,
    // or `sort|name|arity|`.
    void symbol_records(std::ostream& out, symbol const& name) {
        if (!has_manager()) return;
        func_decls functions;
        if (m_func_decls.find(name, functions))
            for (unsigned i = 0; i < functions.get_num_entries(); ++i) {
                func_decl* f = functions.get_entry(i);
                record(out, "function", name, f->get_arity(), f->get_domain(), f->get_range());
            }
        macro_decls macros;
        if (m_macros.find(name, macros) && !macros.empty())
            for (macro_decl const& d : macros)
                record(out, "function", name, d.m_domain.size(), d.m_domain.data(),
                       d.m_body->get_sort());
        psort_decl* sort = nullptr;
        if (m_psort_decls.find(name, sort) && !sort->is_builtin_decl())
            out << "sort" << FIELD << name << FIELD << sort->get_num_params() << FIELD << RECORD;
    }

    // What the logic in force gives a script: `command|name|usage|description`,
    // `builtin|name||` and `builtin-sort|name||`.
    void name_records(std::ostream& out) {
        init_manager();
        for (auto i = begin_cmds(); i != end_cmds(); ++i) {
            cmd* c = (*i).m_value;
            char const* usage = c->get_usage();
            char const* description = c->get_descr(*this);
            out << "command" << FIELD << (*i).m_key << FIELD << (usage ? usage : "") << FIELD
                << (description ? description : "") << RECORD;
        }
        for (auto const& [name, declaration] : m_builtin_decls)
            out << "builtin" << FIELD << name << FIELD << FIELD << RECORD;
        for (auto const& [name, sort] : m_psort_decls)
            if (sort->is_builtin_decl())
                out << "builtin-sort" << FIELD << name << FIELD << FIELD << RECORD;
    }
};

// Stops a command that takes too long. The manager may not be there yet when the command
// starts, and asking for it would make it: a script sets some options before there is one.
class stop : public event_handler {
    cmd_context& m_context;
    ast_manager* m_stopped = nullptr;

public:
    explicit stop(cmd_context& ctx) : m_context(ctx) {}
    void operator()(event_handler_caller_t caller) override {
        if (m_stopped || !m_context.has_manager()) return;
        m_caller_id = caller;
        m_stopped = &m_context.m();
        m_stopped->limit().inc_cancel();
    }
    ~stop() override {
        if (m_stopped && m_context.has_manager() && m_stopped == &m_context.m())
            m_stopped->limit().dec_cancel();
    }
};

context* g_context = nullptr;
std::string g_text;

}  // namespace

EXPORT(pg_version) char const* pg_version() {
    static std::string version = std::to_string(Z3_MAJOR_VERSION) + "." +
                                 std::to_string(Z3_MINOR_VERSION) + "." +
                                 std::to_string(Z3_BUILD_NUMBER);
    return version.c_str();
}

EXPORT(pg_text) char const* pg_text() { return g_text.data(); }
EXPORT(pg_text_len) size_t pg_text_len() { return g_text.size(); }

EXPORT(pg_open) void pg_open(int check) {
    memory::initialize(0);
    memory::exit_when_out_of_memory(true, "");
    delete g_context;
    g_context = nullptr;
    // Options such as `:smt.random_seed` are Z3's globals: a script starts without another's.
    gparams::reset();
    gparams::set("memory_high_watermark_mb", SEARCH_MEGABYTES);
    gparams::set("memory_max_size", MEMORY_MEGABYTES);
    env_params::updt_params();
    set_verbosity_level(0);
    g_context = new context();
    g_context->set_regular_stream(g_regular);
    g_context->set_diagnostic_stream(g_diagnostic);
    install_dl_cmds(*g_context);
    install_proof_cmds(*g_context);
    install_opt_cmds(*g_context);
    install_smt2_extra_cmds(*g_context);
    if (check)
        g_context->set_ignore_check(true);
    else
        g_context->set_solver_factory(mk_smt_strategic_solver_factory());
}

// Runs the commands of `text`, each for at most `limit` milliseconds (or the script's own
// `:timeout`, if that is less); 0, or 1 if there was an error. Lines and columns count from
// the start of `text`, in bytes.
EXPORT(pg_eval) int pg_eval(char const* text, size_t length, unsigned limit) {
    context& ctx = *g_context;
    std::istringstream in(std::string(text, length));
    unsigned& timeout = ctx.params().m_timeout;
    if (timeout == 0 || timeout > limit) timeout = limit;
    params_ref params;
    params.set_bool("error_for_visual_studio", true);
    bool ok = false;
    {
        cmd_context::scoped_redirect redirect(ctx);
        // What `:verbose` tells is for the reader, not an error to read.
        set_verbose_stream(g_regular);
        // `check-sat' has the context's own timer; this one is for the other commands that
        // compute (`simplify', `apply').
        stop handler(ctx);
        scoped_timer timer(limit, &handler);
        try {
            ok = parse_smt2_commands(ctx, in, false, params);
        }
        catch (z3_exception& e) {
            g_diagnostic << "Z3(1, 1): ERROR: " << e.what() << "\n";
        }
    }
    // A script may have sent the errors elsewhere (`:diagnostic-output-channel`), where
    // engine.ts could not read them.
    ctx.set_diagnostic_stream(g_diagnostic);
    std::cout.flush();
    std::cerr.flush();
    std::fflush(nullptr);
    g_regular_buffer.flush();
    g_diagnostic_buffer.flush();
    return ok ? 0 : 1;
}

// Whether the script's options let it ask for a core (0), assumptions (1) or a proof (2): a
// context that only checks answers those commands without looking.
EXPORT(pg_enabled) int pg_enabled(int what) {
    context& ctx = *g_context;
    return what == 0   ? ctx.produce_unsat_cores()
           : what == 1 ? ctx.produce_unsat_assumptions()
                       : ctx.produce_proofs();
}

// Why the last check-sat gave `unknown`.
EXPORT(pg_reason) void pg_reason() { g_text = g_context->reason_unknown(); }

EXPORT(pg_symbol) void pg_symbol(char const* name, size_t length) {
    std::ostringstream out;
    g_context->symbol_records(out, symbol(std::string(name, length)));
    g_text = std::move(out).str();
}

EXPORT(pg_names) void pg_names() {
    std::ostringstream out;
    g_context->name_records(out);
    g_text = std::move(out).str();
}
