# frozen_string_literal: true

# Runs the page's tests with Minitest (./run.ts, `check`), after ./run.rb: the page's hidden code, the program,
# the tests' file, then each test in the order of the file. The first argument counts those
# that another Ruby has run. It reports to a file as `Report` of languages/checks.ts reads it. An error of the
# program before its tests ends Ruby as in a run; one of the tests' file is left in a file of its own.
lambda do |first|
  report = File.open("/playground/report", "w")
  report.sync = true
  say = lambda do |event, text = ""|
    line = text.dup.force_encoding(Encoding::UTF_8).scrub.gsub(/[\\\n]/, "\\" => "\\\\", "\n" => "\\n")
    report.write("#{event} #{line}\n")
  end
  place = eval(File.read("/playground/place.rb"))
  ARGV.clear

  # What stands under `if __FILE__ == $0` in the program is for a run.
  $0 = "tests.rb"
  eval(File.read("/playground/hidden"), TOPLEVEL_BINDING, "hidden.rb", 1)
  begin
    eval(File.read("main.rb"), TOPLEVEL_BINDING, "main.rb", 1)
  rescue SyntaxError => error
    # As in a run (./run.rb): Ruby names the file by this trace.
    error.set_backtrace(["main.rb"])
    raise
  end

  begin
    require "minitest"
    # The tests run below.
    def Minitest.autorun = nil
    Minitest.seed = 0
    # In a message with a trace: the lines of the program and of the tests.
    Minitest.backtrace_filter = Minitest::BacktraceFilter.new(%r{\A/(usr|playground)/|\A<internal:})
    eval(File.read("/playground/tests.rb"), TOPLEVEL_BINDING, "tests.rb", 1)
  rescue Exception => error
    line = error.backtrace_locations&.find { _1.path == "tests.rb" }&.lineno
    said = error.detailed_message(highlight: false, error_highlight: false)
    line ||= said[/\Atests\.rb:(\d+): /, 1]
    File.write("/playground/broken", "#{"line #{line}: " if line}#{said.sub(/\Atests\.rb:\d+: /, "")}")
    exit!(1)
  end

  tests = Minitest::Runnable.runnables.flat_map do |suite|
    suite.methods_matching(/^test_/).map { [suite, _1, suite.instance_method(_1).source_location] }
  end
  # Those of the file, in its order; a method made by the program has a place in another.
  tests = tests.select { |*, (path)| path == "tests.rb" }.sort_by { |*, (_, line)| line }

  tests.drop(first).each do |suite, method|
    # `it "adds"` in `describe "total"` is the method `test_0001_adds` of the class `total`.
    name = method.sub(/\Atest_\d{4}_/, "")
    say.call("begin", name == method ? method : "#{suite} › #{name}")
    begin
      result = suite.new(method).run
      failure = result.failures.find { !_1.is_a?(Minitest::Skip) }
      if failure.is_a?(Minitest::UnexpectedError)
        error = failure.error
        # Minitest shortens the trace of this one, and says so in place of its message.
        def error.message = "stack level too deep" if error.is_a?(SystemStackError)
        at = place.call(error)
        say.call("at", at) if at
        # Ruby's own suggestion comes with it ("Did you mean?").
        say.call("failed", error.detailed_message(highlight: false, error_highlight: false))
      elsif failure
        say.call("failed", failure.message)
      elsif result.skipped?
        skip = result.failure
        reason = skip.message.delete_prefix("Skipped, no message given")
        # Whose `skip` it was: only the tests may switch a test off.
        if skip.backtrace&.find { _1.match?(/\A(main|tests)\.rb:/) }&.start_with?("main.rb:")
          say.call("failed", "the program skipped the test\n#{reason}".chomp)
        else
          say.call("skip", reason)
        end
      else
        say.call("ok")
      end
    rescue SystemExit => error
      say.call("failed", "the program ended here: exit(#{error.status})")
    end
  end
  say.call("end")
  exit!(0)
end.call(ARGV.first.to_i)
