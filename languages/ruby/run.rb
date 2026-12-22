# frozen_string_literal: true

# Loaded before the program (`ruby -r`). Output goes out as it is written, uncaught exceptions get
# Ruby's own hints ("Did you mean?" and the underlined code), the place of the one that ends the
# program is left in a file for the editor (./run.ts, ./messages.ts), and what a page has not says so.
$stdout.sync = true

# The first handler set is the last to run.
at_exit do
  error = $!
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

require "error_highlight"
require "did_you_mean"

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
