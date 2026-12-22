# frozen_string_literal: true

# Loaded before the program (`ruby -r`). Output goes out as it is written, uncaught exceptions get
# Ruby's own hints ("Did you mean?" and the underlined code), the place of the one that ends the
# program is left in a file for the editor (./run.ts, ./messages.ts), and what a page has not says so.
$stdout.sync = true

finish = lambda do |error|
  next if error.nil? || error.is_a?(SystemExit)
  # Ruby names the file before a syntax error's message by its trace, which is empty here.
  error.set_backtrace(["main.rb"]) if error.is_a?(SyntaxError) && error.backtrace&.empty?
  if (place = error.backtrace_locations&.find { _1.path == "main.rb" })
    # The columns, if Ruby can tell: only for a line of ASCII, where a byte is a character.
    spot = ErrorHighlight.spot(error) if [NameError, TypeError, ArgumentError].any? { _1 === error }
    columns = spot.values_at(:first_column, :last_column) if spot && spot[:first_lineno] == place.lineno
    message = error.detailed_message(highlight: false, error_highlight: false)
    File.write("/playground/error", [place.lineno, *(columns || [-1, -1]), message].join("\n"))
  end
  # To end by a signal, as Ruby does for these, would stop the module.
  if error.is_a?(SignalException)
    $stderr.write(error.full_message(highlight: false))
    exit!(1)
  end
rescue NoMemoryError
  # Ruby still reports the error itself.
end
# The first handler set is the last to run. Without memory it does not start, and Ruby reports that at
# the handler's first line: line 0 shows as `main.rb` alone.
eval("at_exit { finish.($!) }", binding, "main.rb", 0)

require "error_highlight"
require "did_you_mean"

# With libraries of the site's own, a file that `require` does not find is an error that says what
# there is (./site.ts).
if File.exist?("/playground/there")
  there = File.read("/playground/there")
  LoadError.prepend(Module.new do
    define_method(:detailed_message) do |**options|
      path ? "#{super(**options)}\nThis playground has #{there}." : super(**options)
    end
  end)
end

# WASI starts no programs. `Process.fork` says so itself, and `Process.respond_to?(:fork)` is false.
no_programs = ->(*, **) do
  raise NotImplementedError, "this playground has no other programs", caller_locations(1)
end
%i[system ` spawn exec fork].each do |name|
  Kernel.define_method(name, &no_programs)
  Kernel.send(:private, name)
  Kernel.define_singleton_method(name, &no_programs)
end
Process.define_singleton_method(:spawn, &no_programs)
Process.define_singleton_method(:exec, &no_programs)
IO.define_singleton_method(:popen, &no_programs)

# A run has the files for itself: every lock is free.
class File
  def flock(_operation) = 0
end

# Ruby shows no frames of a file with this name: an error in one of these methods is at the program's call.
eval(<<~'RUBY', binding, "<internal:playground>")
  # WASI has no other processes and few signals. For the ones in UNSENT Ruby says that all went well.
  class << Process
    UNSENT = Signal.list.values_at("ILL", "BUS", "FPE", "KILL", "SEGV", "STOP").freeze
    private_constant :UNSENT
    alias_method :__kill, :kill
    private :__kill

    def kill(signal, pid, *pids)
      number = signal.is_a?(Integer) ? signal : Signal.list[signal.to_s.delete_prefix("SIG")]
      raise Errno::ENOTSUP if UNSENT.include?(number)
      __kill(signal, pid, *pids)
    rescue Errno::ENOTSUP
      to = [pid, *pids].join(", ")
      raise NotImplementedError, "this playground cannot send signal #{signal} to process #{to}", cause: nil
    end
  end

  # WASI has no time zones.
  ENV.singleton_class.prepend(Module.new do
    %i[[]= store update merge! replace].each do |name|
      define_method(name) do |*arguments, &block|
        changed = super(*arguments, &block)
        if !@told && !self["TZ"].to_s.match?(/\A((UTC|GMT)0?)?\z/)
          @told = true
          $stderr.puts "main.rb: TZ has no effect: this playground knows only UTC and fixed offsets, " \
                       "as in Time.now.localtime(\"+09:00\")"
        end
        changed
      end
    end
  end)
RUBY
