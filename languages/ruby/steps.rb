# frozen_string_literal: true

# Loaded before the program for the output `steps`, after ./run.rb: tells the worker each place that the program comes
# to, and what is in its variables, as ../frames.ts has it. Each moment is one write to the file `steps`; `end` says
# that an error ended the program. ./hidden.rb runs the program.
#
# The file `program` says what the text has (./server.rb, `statements`), a line each, with a tab between two names: the
# global variables that the program sets, its constants, its classes and modules; the lines with a method whose body no
# trace point tells of; then for each of its lines the line on
# which the statement there begins, and the local variables that are set there, each with the line where that ends.
#
# A trace point for one compiled program hears of nothing else, so a library runs at its full speed. A block belongs to the
# method that it stands in, as a loop does: its variables are shown there while it runs. A lambda is a function of its
# own, and so is a block whose method has ended.
module Playground
  # A value as text, as far as it is shown (`said`), and how much there is if that is not all (`note`). As `inspect`
  # writes it, without addresses; what the program itself has to say of its objects is not called.
  class Text
    # What a value may take: its characters, the items of a collection in it, and how deep it goes.
    LENGTH, ITEMS, DEPTH = 200, 20, 6
    OWN = %w[main.rb hidden.rb].freeze
    METHOD = Kernel.instance_method(:method)
    VARIABLES = Kernel.instance_method(:instance_variables)
    VARIABLE = Kernel.instance_method(:instance_variable_get)
    CLASS = Kernel.instance_method(:class)

    # `count`: how many values are written in it, if it holds others; `first`: `-` if they have no numbers.
    attr_reader :said, :note, :count, :first

    # Whether an object is of a kind that the program defines, or has nothing else to say of itself.
    def self.plain?(value)
      inspect = METHOD.bind_call(value, :inspect)
      inspect.owner == Kernel || OWN.include?(inspect.source_location&.first)
    rescue NameError
      true
    end

    # Whether two variables with the same object see each other's changes, but for texts: that would be said of each
    # name that is handed on.
    def self.shared?(value)
      case value
      when Array, Hash, Set, Struct then true
      when Data, Module, Proc, Exception, Numeric, String, Symbol, nil, true, false then false
      else plain?(value) && !VARIABLES.bind_call(value).empty?
      end
    end

    def initialize(value)
      @left = LENGTH
      @inside = []
      @said = of(value)
      count, word =
        case value
        when String then [value.size, "characters"]
        when Array, Hash, Set then [value.size, "items"]
        end
      @note = "#{count.to_s.gsub(/(?<=\d)(?=(\d{3})+\z)/, ",")} #{word}" if count && @is_cut
    end

    private

    def cut(text, ending = "")
      return text if text.size <= LENGTH
      @is_cut = true
      "#{text[0, LENGTH]}…#{ending}"
    end

    def of(value)
      case value
      when String then cut(value[0, LENGTH + 1].inspect, '"')
      when Array then within(value, "[", "]") { value.lazy.map { ["", _1] } }
      when Hash then within(value, "{", "}") { value.lazy.map { |key, one| [key_of(key), one] } }
      when Set then within(value, "Set[", "]") { value.each.lazy.map { ["", _1] } }
      when Struct then named(value, "struct ", Struct.instance_method(:to_h).bind_call(value))
      when Data then named(value, "data ", Data.instance_method(:to_h).bind_call(value))
      when Proc then value.lambda? ? "lambda" : "proc"
      when Module then value.name || clean(value.inspect)
      when nil, true, false, Numeric, Symbol then cut(value.inspect)
      else
        return clean(value.inspect) unless Text.plain?(value)
        named(value, "", VARIABLES.bind_call(value).to_h { [_1, VARIABLE.bind_call(value, _1)] })
      end
    rescue StandardError
      "#<#{name_of(value)}>"
    end

    def name_of(value) = CLASS.bind_call(value).name || "Object"

    # Without addresses, on one line.
    def clean(text) = cut(text.gsub(/:?0x\h{8,}/, "").split.join(" "))

    def key_of(key)
      return "#{of(key)} => " unless key.is_a?(Symbol)
      key.inspect.match?(/\A:[\p{L}_][\p{L}\p{N}_]*[?!]?\z/) ? "#{key}: " : "#{key.to_s.inspect}: "
    end

    def named(value, kind, parts)
      return "#<#{kind}#{name_of(value)}>" if parts.empty?
      within(value, "#<#{kind}#{name_of(value)} ", ">") { parts.map { |name, one| ["#{name}=", one] } }
    end

    # The parts of a value, each a word before it and a value.
    def within(value, before, after)
      if @left.negative? || @inside.size == DEPTH || @inside.any? { _1.equal?(value) }
        return "#{before.rstrip}…#{after}"
      end
      @inside.push(value)
      texts = []
      is_cut = false
      yield.each do |word, one|
        if (is_cut = texts.size == ITEMS || @left.negative?)
          texts << "…"
          break
        end
        texts << (word + of(one))
        @left -= texts.last.size + 2
      end
      @inside.pop
      # The whole ends last.
      @is_cut = is_cut
      @count = texts.size
      @first = ("-" unless Array === value)
      "#{before}#{texts.join(", ")}#{after}"
    end
  end

  # A method or a lambda under way, or the program: `set` are the names that have a value, if only nil.
  Call = Struct.new(:number, :title, :method, :set)

  # What runs in a call: its own code, or a block in it. `sees` are the variables that it can name, `names` those of
  # them that are shown with it, and `code` is the line on which the block begins. `statement` is the line on which the
  # statement begins that it is in, `line` where that was heard of, and `sets` what is to have a value once the program
  # has left some lines.
  Frame = Struct.new(:call, :binding, :sees, :names, :code, :statement, :line, :sets)

  class Watcher
    # The calls that are shown, the innermost ones.
    CALLS = 6

    def initialize
      @globals, @constants, @classes, unheard, *lines = File.read("/playground/program").lines(chomp: true).map { _1.split("\t") }
      @statements = lines.map { |begins, *| begins.to_i }
      @unheard = unheard.map(&:to_i)
      # By the statement: each name, and the lines on which it gets its value.
      @sets = Hash.new { |hash, key| hash[key] = [] }
      lines.each.with_index(1) do |(begins, *sets), line|
        sets.each_slice(2) { |name, last| @sets[begins.to_i] << [name.to_sym, line..last.to_i] }
      end
      @globals.map!(&:to_sym)
      @out = File.open("/playground/steps", "w")
      @count = 0
      # The fibers that wait for one another, and what runs in each.
      @fibers = [Fiber.current]
      @frames = {}.compare_by_identity
      @frames[Fiber.current] = [Frame.new(Call.new(0, "Program", nil, []))]
      @trace = TracePoint.new(:line, :call, :return, :b_call, :b_return) { hear(_1) }
    end

    def start
      compiled = TracePoint.new(:script_compiled) do |point|
        next unless point.instruction_sequence.path == "main.rb"
        compiled.disable
        @trace.enable(target: point.instruction_sequence)
      end
      compiled.enable
    end

    def finish(error)
      @trace.disable
      if error.nil? then tell(0, false)
      elsif !error.is_a?(SystemExit) then @out.syswrite("end")
      end
    end

    private

    def hear(point)
      fiber = Fiber.current
      unless @fibers.last.equal?(fiber)
        at = @fibers.index { _1.equal?(fiber) }
        @fibers = at ? @fibers[..at] : [*@fibers, fiber]
      end
      frames = @frames[fiber] ||= []
      case point.event
      when :line then come(point)
      when :call, :b_call
        frames << enter(point)
        come(point) if point.event == :call && @unheard.include?(point.lineno)
      else leave(frames, point.return_value, point.method_id == :initialize)
      end
    end

    def running = @fibers.flat_map { @frames[_1] }

    def come(point)
      *around, frame = running
      if frame.binding.nil?
        frame.binding = point.binding
        frame.sees = frame.names = frame.binding.local_variables
      end
      line = point.lineno
      statement = @statements[line - 1] || 0
      statement = line if statement.zero?
      # A block on the line of its statement is a part of that, and so is a further line.
      return if frame.statement.nil? && around.reverse.find { _1.call.equal?(frame.call) }&.statement == statement
      return if frame.statement == statement && frame.line != line
      settle(frame, line)
      frame.statement, frame.line, frame.sets = statement, line, [*frame.sets, *@sets[statement]]
      tell(line, false)
    end

    # The program goes on at `line`, or leaves the frame: what was set before has its value.
    def settle(frame, line = nil)
      frame.sets, done = (frame.sets || []).partition { |_, lines| line && lines.begin < line && line <= lines.end }
      frame.call.set |= done.map(&:first)
    end

    def enter(point)
      binding, parameters = point.binding, point.parameters
      sees = binding.local_variables
      given = parameters.map { _1[1] } & sees
      return Frame.new(call(title_of(point), point, given), binding, sees, sees) if point.event == :call

      home = running.reverse.find { is_around(_1, point, binding, given) }
      own = home ? given | (sees - home.sees) : sees
      # Only a lambda needs all its parameters.
      if home.nil? || parameters.any? { |kind, _| kind == :req }
        title = home || point.method_id.nil? ? "lambda" : "block in #{point.method_id}"
        return Frame.new(call(title, point, given), binding, sees, own, point.lineno)
      end
      home.call.set = home.call.set - own | given
      Frame.new(home.call, binding, sees, home.names | own, point.lineno)
    end

    def call(title, point, given) = Call.new(@count += 1, title, point.method_id, given)

    # Whether a block stands in what runs in `frame`: it is another one, and sees the same variables.
    def is_around(frame, point, binding, given)
      return false if frame.binding.nil? || frame.call.method != point.method_id || frame.code == point.lineno
      (frame.sees - given).all? do |name|
        binding.local_variable_defined?(name) && value_of(frame.binding, name).equal?(value_of(binding, name))
      end
    end

    def value_of(binding, name) = binding.local_variable_get(name)

    def title_of(point)
      owner, name = point.defined_class, point.method_id
      return name.to_s if owner == Object || owner.nil?
      return "#{owner.name}##{name}" unless owner.singleton_class?
      of = owner.attached_object
      of.is_a?(Module) ? "#{of.name}.#{name}" : name.to_s
    end

    # A call or a block ends, and what is around it goes on with its statement.
    def leave(frames, value, is_new)
      frame = frames.last or return
      settle(frame)
      caller = running[-2]
      is_block = caller && running[..-2].any? { _1.call.equal?(frame.call) }
      if !is_block then tell(caller&.line || 0, true, (value unless is_new))
      elsif frame.statement then tell(caller.line || 0, true)
      end
      frames.pop
    end

    # `begun` says that the statement on this line goes on. `given` is what the innermost call returns.
    def tell(line, begun, given = nil)
      # Of each call its innermost block.
      program, *calls = running.to_h { [_1.call.number, _1] }.values
      shown = calls.last(CALLS)
      lines = ["#{line}\t#{begun ? 1 : 0}\t#{calls.size - shown.size}", "\t0\tProgram"]
      locals(lines, program)
      of_program(lines)
      shown.each do |frame|
        lines << "\t#{frame.call.number}\t#{frame.call.title}"
        of_self(lines, frame.binding.receiver) if frame.call.method
        locals(lines, frame)
      end
      add(lines, "returns", given) unless given.nil?
      @out.syswrite(lines.join("\n"))
    end

    def locals(lines, frame)
      frame.names&.each do |name|
        value = value_of(frame.binding, name)
        add(lines, name, value) unless value.nil? && !frame.call.set.include?(name)
      end
    end

    # The object whose method runs.
    def of_self(lines, object)
      add(lines, "self", object) unless object.equal?(TOPLEVEL_BINDING.receiver) || Module === object
    end

    # What the program holds beside its local variables.
    def of_program(lines)
      main = TOPLEVEL_BINDING.receiver
      main.instance_variables.each { add(lines, _1, main.instance_variable_get(_1)) }
      # One that is not set yet is nil.
      @globals.each { |name| TOPLEVEL_BINDING.eval(name.to_s).then { add(lines, name, _1) unless _1.nil? } }
      @constants.each { |path| add(lines, path, Object.const_get(path)) if Object.const_defined?(path) }
      @classes.each do |path|
        next unless Object.const_defined?(path) && (type = Object.const_get(path)).is_a?(Module)
        type.class_variables(false).each { add(lines, "#{path}.#{_1}", type.class_variable_get(_1)) }
        type.instance_variables.each { add(lines, "#{path}.#{_1}", type.instance_variable_get(_1)) }
      end
    end

    # A line for a variable, but for a class under its own name: the text has that.
    def add(lines, name, value)
      return if Module === value && value.name == name.to_s
      text = Text.new(value)
      lines << [name, text.said, text.note, (value.__id__ if Text.shared?(value)), text.count, text.first].join("\t")
    end
  end
end

watcher = Playground::Watcher.new
at_exit { watcher.finish($!) }
watcher.start
# The program finds no name of ours.
Object.__send__(:remove_const, :Playground)
