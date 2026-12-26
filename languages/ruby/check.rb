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

  declared = lambda do
    Minitest::Runnable.runnables.flat_map { |suite| suite.methods_matching(/^test_/).map { [suite, _1] } }
  end
  begin
    require "minitest"
    # The tests run below.
    def Minitest.autorun = nil
    Minitest.seed = 0
    # In a message with a trace: the lines of the program and of the tests.
    Minitest.backtrace_filter = Minitest::BacktraceFilter.new(%r{\A/(usr|playground)/|\A<internal:})
    programs = declared.call
    eval(File.read("/playground/tests.rb"), TOPLEVEL_BINDING, "tests.rb", 1)
  rescue Exception => error
    line = error.backtrace_locations&.find { _1.path == "tests.rb" }&.lineno
    said = error.detailed_message(highlight: false, error_highlight: false)
    line ||= said[/\Atests\.rb:(\d+): /, 1]
    File.write("/playground/broken", "#{"line #{line}: " if line}#{said.sub(/\Atests\.rb:\d+: /, "")}")
    exit!(1)
  end

  # Those of the file, in its order; a method made by the program has a place in another. An `it` without
  # a block is a test to come. Minitest makes its body, so its place is in Minitest's own file, the program's
  # too: those that were there before the tests are the program's. It stands
  # after the test before it in its `describe`, or before the next one, or last.
  pending = defined?(Minitest::Spec::DSL) && Minitest::Spec::DSL.instance_method(:it).source_location.first
  tests = declared.call.group_by(&:first).flat_map do |suite, methods|
    placed = methods.map(&:last).sort.filter_map do |method|
      path, line = suite.instance_method(method).source_location
      if path == "tests.rb"
        [method, line]
      elsif path && path == pending && !programs.include?([suite, method])
        [method, nil]
      end
    end
    at = [placed.filter_map(&:last).first || Float::INFINITY, -1]
    placed.map { |method, line| [suite, method, line ? at = [line, 0] : at] }
  end
  tests = tests.each_with_index.sort_by { |(*, at), index| [*at, index] }.map(&:first)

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
        # Minitest's own words for none.
        reason = skip.message.sub(/\A(?:Skipped, no message given|\(no tests defined\)\z)/, "")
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
