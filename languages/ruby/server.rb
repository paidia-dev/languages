# frozen_string_literal: true

# What the package asks Ruby about a program it does not run: diagnostics, hover, definitions, completion, the
# inferred types, the bytecode and the syntax tree. Runs in an instance that stays
# (./playground.c, `--serve`): `$pg_call` answers a request, JSON in and out: `[method, argument, …]`
# with `[answer]`, or `[null, message]` if it raised.
#
# The sources, all from Ruby's own distribution and unmodified:
#
#   Prism                 Ruby's parser: errors, warnings and the tree
#   TypeProf              the types of the program: hover, definitions, completion after a dot, signatures
#   RBS                   the signatures and documentation of Ruby's core and standard library
#   repl_type_completor   irb's completion: names, and whatever TypeProf has no answer for
#
# TypeProf and the signatures take seconds to load, so `load` does it apart from the start; `hover`,
# `definitions`, `complete` and `types` come after it.
module Playground
  # The names a program finds before it requires anything: constants, global variables, methods.
  NAMES = ObjectSpace.each_object(Module).flat_map do
    _1.constants(false) + _1.instance_methods(false) + _1.private_instance_methods(false) +
      _1.singleton_methods(false)
  end.concat(global_variables).to_h { [_1.to_s, true] }.except("Playground").freeze
end

require "json"
require "prism"

module Playground
  FILE = "main.rb"
  UTF16 = Encoding::UTF_16LE

  # Files that the libraries here load, and that a program does not find.
  STAND_INS = %w[rubygems.rb ripper.rb rbs/cli.rb open3.rb].freeze

  # LSP's completion item kinds.
  METHOD, VARIABLE, CLASS, KEYWORD = 2, 6, 7, 14

  # The parts of a statement that hold others, and what only orders the text: a step of a run is none of these.
  PARTS = [
    Prism::StatementsNode, Prism::WhenNode, Prism::InNode, Prism::ElseNode, Prism::RescueNode, Prism::EnsureNode
  ].freeze
  QUIET = [
    *PARTS, Prism::DefNode, Prism::ClassNode, Prism::ModuleNode, Prism::SingletonClassNode, Prism::BeginNode,
    Prism::AliasMethodNode, Prism::UndefNode
  ].freeze
  ORDERS = %i[
    require require_relative include extend prepend using private public protected module_function private_constant
    private_class_method attr_reader attr_writer attr_accessor
  ].freeze

  # A name of the text: `private` for a method no other object may call (a protected one too),
  # `apart` for one that only its scope or its receiver offers.
  Known = Struct.new(:kind, :private, :apart)

  # The nodes at whose name TypeProf shows the type of what the name stands for.
  USE = /::(Call|Constant(Path|Read|Write)|(Local|Instance|Class|Global)Variable(Read|Write))Node\z/

  class << self
    def answer(request)
      name, *arguments = JSON.parse(request)
      # A tree of a long expression is deeper than JSON's limit of 100.
      JSON.generate([public_send(name, *arguments)], max_nesting: 0)
    rescue StandardError, SystemStackError => error
      JSON.generate([nil, error.message])
    end

    def version = RUBY_VERSION

    # Prism's errors, and its warnings: those Ruby always prints, and those `ruby -w` adds. With
    # `there`, a sentence on what there is, a file that `require` does not find is a warning.
    def diagnose(text, there = "")
      result = Prism.parse(text, filepath: FILE)
      found = result.errors.map { [_1, 1] } +
        result.warnings.map { [_1, _1.level == :default ? 2 : 4] }
      found = found.map do |entry, severity|
        { range: range(entry.location), severity:, source: "ruby", message: entry.message }
      end
      return found if there.empty? || !result.success?
      found + not_there(result.value).map do |name|
        message = "cannot load such file -- #{name.unescaped}\n#{there}"
        { range: range(name.location), severity: 2, source: "ruby", message: }
      end
    end

    # Loads TypeProf and the signatures, about a fifth of a second of the work at each call; says
    # whether more is left.
    def load
      @pause_at = now + 0.2
      @loading ||= Fiber.new { load_types }
      @loading.resume
      @loading.alive?
    end

    # The name at the position, if hover may have an answer for it: known without the types.
    def name_at(text, line, character)
      word, first = word_at(text, offset_of(text, line, character))
      word if word && named_at(text, first)
    end

    # The signature and the documentation of the name at the position, as Markdown. Nothing where
    # TypeProf's answer is for something else: a text, a key, a parameter that is never read.
    def hover(text, line, character)
      word, first, last = word_at(text, offset_of(text, line, character))
      return if word.nil? || ReplTypeCompletor::Result::RESERVED_WORDS.include?(word)
      node, scope = named_at(text, first)
      return if node.nil?
      infer(text)
      return signature_of(node, word) if node.is_a?(Prism::DefNode)
      # Where a variable gets its value from a block or an assignment to several, TypeProf shows the
      # type of the whole: its first use has its own.
      node = first_in(scope, node.name) { _1.is_a?(Prism::LocalVariableReadNode) } or return unless node.class.name.match?(USE)
      shown = @service.hover(FILE, position(text, name_of(node).start_character_offset)) if @parsed
      shown = nil if shown.nil? || shown.match?(/\A(\?\?\?|untyped\z)/)
      owner, method = shown&.match(/\A(.*?)#(\S+) : /m)&.captures
      if method.nil? && node.is_a?(Prism::CallNode)
        # What irb would document for the text up to the end of the word.
        shown = nil
        documented = analyze(text[0...last])&.doc_namespace("")
        owner, method = documented.split(/[#.]/, 2) if documented&.match?(/[#.]#{Regexp.escape(word)}\z/)
        singleton = documented&.include?(".")
      elsif method
        owner = owner[/\Asingleton\((.*)\)\z/, 1] || owner
        singleton = shown.start_with?("singleton(")
        owner = class_of(owner)
      end
      if method
        # TypeProf names an alias by the method it stands for: `collect` for `map`.
        type = owner[/\A[\w:]+/]
        aliased = definition(type, word.to_sym, singleton)
        method = word if aliased
        definition = aliased || definition(type, method.to_sym, singleton)
        name = "#{owner}#{singleton ? "." : "#"}#{method}"
        signatures = shown&.split(" : ", 2)&.last&.split(" | ")
        signatures = definition.method_types.map { short(_1.to_s) } if definition
        return if signatures.nil?
        return code(signatures.map { "#{name}: #{_1}" }.join("\n")) + prose(definition&.comments)
      end
      # The class that TypeProf found: one of the text's own may have the name of one of Ruby's.
      type = shown[/\Asingleton\(([\w:]+)/, 1] if shown && word.match?(/\A[A-Z]/)
      # It finds none in a text that does not parse, and for the name in `Struct.new(:a)` the class that this makes.
      if node.is_a?(Prism::ConstantReadNode) && type&.split("::")&.last != word && !names_in(text).key?(word) &&
          (comments = class_comments(word))
        return code("#{word}: singleton(#{word})") + prose(comments)
      end
      code("#{word}: #{shown}") + prose(class_comments(type)) if shown
    end

    # The ranges at which the text itself defines the name at the position.
    def definitions(text, line, character)
      word, first = word_at(text, offset_of(text, line, character))
      node, scope = named_at(text, first) if word
      return [] if node.nil?
      return [range(name_of(node))] if node.is_a?(Prism::DefNode)
      if scope && !node.is_a?(Prism::CallNode)
        return [range(name_of(first_in(scope, node.name) { !_1.is_a?(Prism::CallNode) }))]
      end
      return [] unless infer(text)
      found = @service.definitions(FILE, position(text, name_of(node).start_character_offset))
      found.filter_map { |path, at| at.to_lsp if path == FILE }.uniq
    end

    # Completion items at the position: `[label, kind, detail]`. Only names the program has: its own,
    # Ruby's, and those of the libraries it requires; after a receiver, public ones.
    def complete(text, line, character)
      offset = offset_of(text, line, character)
      before = text[0...offset]
      prefix = before[/[\p{Alnum}_@$]*\z/]
      stem = before[0...before.size - prefix.size]
      return required(before, prefix) if stem.match?(/\brequire(_relative)?[ (]*["'][^"'\n]*\z/)
      receiver = stem[/(&\.|::|(?<!\.)\.)\z/]
      own = names_in(text)
      libraries = libraries_of(text)
      has = ->(name) { NAMES.key?(name) || own.key?(name) || (library_names[name] & libraries).any? }
      found = receiver ? members(text, stem, receiver, offset) : {}
      # A receiver whose type is not known may be an object of any class of the text.
      mine = own.select do |name, known|
        next unless name.start_with?(prefix)
        receiver ? found.empty? && known.kind == METHOD && !known.private : !known.apart
      end
      found = found.select { |name, _| has[name] && !own[name]&.private }
      analyze(before)&.completion_candidates&.each do |rest|
        label = prefix + rest
        found[label] ||= [kind_of(label, receiver), nil] if has[label] || !receiver && reserved?(label)
      end
      mine.each { |name, known| found[name] ||= [known.kind, nil] }
      site_constants.each do |name, library|
        found[name] ||= [CLASS, nil] if !receiver && name.start_with?(prefix) && libraries.include?(library)
      end
      found.map { |label, (kind, detail)| [label, own[label]&.kind || kind, detail] }
    end

    # The signatures TypeProf infers for the program, in RBS; nil if the text does not parse.
    def types(text)
      @service.dump_declarations(FILE) if infer(text)
    end

    # The bytecode of Ruby's virtual machine, as `ruby --dump=insns` lists it.
    def bytecode(text)
      RubyVM::InstructionSequence.compile(text, FILE, FILE).disasm
    end

    # Prism's syntax tree: `{ label, kind, range, children }`; nil if the text does not parse.
    def tree(text)
      result = Prism.parse(text, filepath: FILE)
      node(result.value) if result.success?
    end

    # What ./steps.rb and ./run.ts need of a program to show it step by step. `lines`: for each line the statement there,
    # as its place in `places`, or nil, and the local variables that the line sets, each with the line where that ends. `places`: the statements, each
    # `{ title, range, quiet }`, up to the statements in it. `globals`, `constants`, `classes`: the names of those that
    # the program makes. `unheard`: the lines with a method like `def twice(n) = 2 * n`, whose body Ruby's trace points
    # do not tell of.
    def statements(text)
      result = Prism.parse(text, filepath: FILE)
      source = result.source
      last_line = source.line(text.bytesize)
      # Where the code of each line ends: before a comment.
      ends = (1..last_line).map do |line|
        first = source.offsets[line - 1]
        code = text.byteslice(first...(source.offsets[line] || text.bytesize))
        comment = result.comments.find { _1.location.start_line <= line && line <= _1.location.end_line }&.location
        code = code.byteslice(0, [comment.start_offset - first, 0].max) if comment
        first + code.rstrip.bytesize
      end
      found = {}
      each_statement(result.value) do |node|
        from, to = node.location.start_offset, node.location.end_offset
        first = node.location.start_line
        if (inner = lines_in(node).select { _1 > first }.min)
          line = (first...inner).reverse_each.find { ends[_1 - 1] > source.offsets[_1 - 1] }
          to = ends[line - 1]
        end
        quiet = QUIET.include?(node.class) || (node in Prism::CallNode[receiver: nil, name:] and ORDERS.include?(name))
        is_method = node.is_a?(Prism::DefNode)
        # Those that share a line are one. A method on one line only defines, until it is called.
        (first..source.line(to)).filter_map { found[_1] }.each do |other|
          from, to = [from, other[0]].min, [to, other[1]].max
          is_method ||= other[3]
          quiet = is_method || (quiet && other[2])
        end
        (source.line(from)..source.line(to)).each { found[_1] = [from, to, quiet, is_method] }
      end
      places = found.values.uniq
      sets, globals, constants, classes, unheard = made(result.value)
      {
        places: places.map { |from, to, quiet, _| place(source, ends, from, to).merge(quiet:) },
        lines: (1..last_line).map { [places.index(found[_1]), sets[_1].uniq] },
        globals:,
        constants:,
        classes:,
        unheard:,
      }
    end

    private

    # Calls the block with each statement in a node, those in others too.
    def each_statement(node, &block)
      node.compact_child_nodes.each do |child|
        # What a text holds is a part of the text.
        next if child.is_a?(Prism::EmbeddedStatementsNode)
        is_statement = node.is_a?(Prism::StatementsNode) || (PARTS.include?(child.class) && !child.is_a?(Prism::StatementsNode)) ||
          (child.is_a?(Prism::IfNode) && node.is_a?(Prism::IfNode) && child.equal?(node.subsequent))
        yield child if is_statement
        each_statement(child, &block)
      end
    end

    # The lines on which the parts of a statement begin, but not those in the parts.
    def lines_in(node)
      node.compact_child_nodes.flat_map do |child|
        next [] if child.is_a?(Prism::EmbeddedStatementsNode)
        is_part = PARTS.include?(child.class) || (child.is_a?(Prism::IfNode) && node.is_a?(Prism::IfNode))
        is_part ? [child.location.start_line] : lines_in(child)
      end
    end

    # The part of the text between two offsets, with its first line as the title.
    def place(source, ends, from, to)
      first, last = source.line(from), source.line(to)
      title = source.slice(from, (first == last ? to : ends[first - 1]) - from)
      at = ->(line, offset) { { line: line - 1, character: source.code_units_column(offset, UTF16) } }
      { title: first == last ? title : "#{title} …", range: { start: at[first, from], end: at[last, to] } }
    end

    # The names that the program gives something: by the line the local variables, then the global ones, the constants,
    # and the classes and modules. Last the lines of `unheard`.
    def made(root)
      sets = Hash.new { |hash, line| hash[line] = [] }
      globals, constants, classes, unheard = [], [], [], []
      visit = lambda do |node, path|
        case node
        when Prism::ClassNode, Prism::ModuleNode
          path = [*path, node.constant_path.slice]
          classes << path.join("::")
        when Prism::DefNode, Prism::SingletonClassNode then path = nil
        end
        if node in Prism::DefNode[body: Prism::StatementsNode[body: [first, *]]]
          unheard << node.location.start_line unless first.newline? || first.is_a?(Prism::ParenthesesNode)
        end
        case node.class.name
        when /::LocalVariable\w*(Write|Target)Node\z/ then sets[node.location.start_line] << [node.name, node.location.end_line]
        when /::GlobalVariable\w*(Write|Target)Node\z/ then globals << node.name
        when /::Constant(?!Path)\w*(Write|Target)Node\z/
          constants << [*path, node.name].join("::") if path
        end
        node.compact_child_nodes.each { visit[_1, path] }
      end
      visit[root, []]
      [sets, globals.uniq, constants.uniq, classes.uniq, unheard]
    end

    # The names of files that a `require` of the program does not find, but where it says what then.
    def not_there(node)
      case node
      in Prism::BeginNode[rescue_clause: Prism::RescueNode] | Prism::RescueModifierNode then []
      in Prism::CallNode[name: :require, receiver: nil, arguments: { arguments: [Prism::StringNode => name] }]
        feature = name.unescaped
        # Some features, such as `set`, are in Ruby itself and have no file.
        built_in = $LOADED_FEATURES - STAND_INS
        found = built_in.intersect?([feature, "#{feature}.rb", "#{feature}.so"])
        found || $LOAD_PATH.resolve_feature_path(feature) ? [] : [name]
      else node.compact_child_nodes.flat_map { not_there(_1) }
      end
    end

    def now = Process.clock_gettime(Process::CLOCK_MONOTONIC)

    # Ends this part of the loading if its time is over.
    def pause = (Fiber.yield if now > @pause_at)

    def load_types
      stand_in
      # Without TypeProf's own language server and command line: they need sockets and a terminal.
      %w[rbs typeprof/version typeprof/code_range typeprof/diagnostic typeprof/core repl_type_completor].each do
        require _1
        pause
      end
      loader = RBS::EnvironmentLoader.new
      Dir.children(RBS::Repository::DEFAULT_STDLIB_ROOT).each { loader.add(library: _1, version: nil) }
      # What `RBS::Environment.from_loader` does, with a pause after each file.
      $raw_rbs_env = RBS::Environment.new
      loader.each_signature do |_, _, buffer, decls, directives|
        $raw_rbs_env.add_source(RBS::Source::RBS.new(buffer, directives, decls))
        pause
      end
      pausing(
        [TypeProf::Core::AST.singleton_class, :create_rbs_decl],
        [TypeProf::Core::AST::Node, :define, :install],
        [TypeProf::Core::GlobalEnv, :add_static_eval_queue, :add_run],
        [TypeProf::Core::ModuleEntity, :on_ancestors_updated],
        [TypeProf::Core::BaseStaticRead, :on_scope_updated],
        [TypeProf::Core::ScopedStaticRead, :on_cbase_updated],
        [TypeProf::Core::Box, :run],
        [RBS::Environment, :resolve_signature],
      ) do
        @service = TypeProf::Core::Service.new({})
        @builder = RBS::DefinitionBuilder.new(env: $raw_rbs_env.resolve_type_names)
      end
      ReplTypeCompletor::Types.instance_variable_set(:@rbs_builder, @builder)
      # What `require` completes is what a program finds.
      $LOAD_PATH.delete("/types/lib")
    end

    # Runs the block, which calls into code that has no pauses, with one before each call of the given
    # methods: `[owner, name, …]`.
    def pausing(*places)
      hooks = places.map do |owner, *names|
        Module.new do
          names.each do |name|
            define_method(name) do |*arguments, **options, &block|
              Playground.send(:pause)
              super(*arguments, **options, &block)
            end
          end
          owner.prepend(self)
        end
      end
      yield
    ensure
      hooks.each { |hook| hook.instance_methods(false).each { hook.remove_method(_1) } }
    end

    # What the libraries name and nothing here uses: RubyGems, which is asked for gems (there
    # are none), Ruby's old parser, RBS's command line, and processes.
    def stand_in
      gem = Object.const_set(:Gem, Module.new)
      missing = gem.const_set(:MissingSpecError, Class.new(LoadError))
      gem.define_singleton_method(:loaded_specs) { {} }
      specification = gem.const_set(:Specification, Module.new)
      specification.define_singleton_method(:find_by_name) { |name, *| raise missing, name }
      specification.define_singleton_method(:latest_specs) { |*| [] }
      $LOADED_FEATURES.concat(STAND_INS)
      require "rubygems/version"
    end

    def range(location)
      {
        start: { line: location.start_line - 1, character: location.start_code_units_column(UTF16) },
        end: { line: location.end_line - 1, character: location.end_code_units_column(UTF16) },
      }
    end

    # TypeProf's position of an index in `text`.
    def position(text, index)
      before = text[0...index]
      character = before[/[^\n]*\z/].encode(UTF16).bytesize / 2
      TypeProf::CodePosition.from_lsp({ line: before.count("\n"), character: })
    end

    # The index in `text` of an LSP position, whose columns count UTF-16 units.
    def offset_of(text, line, character)
      start = 0
      line.times { start = (text.index("\n", start) || (return text.size)) + 1 }
      units = 0
      while units < character && start < text.size && text[start] != "\n"
        units += text[start].ord > 0xFFFF ? 2 : 1
        start += 1
      end
      start
    end

    # The name at an index of `text`, and the indices where it starts and ends.
    def word_at(text, offset)
      first = text[0...offset][/[\p{Alnum}_@$]*\z/].then { offset - _1.size }
      name = text.match(/\G[@$]*[\p{Alnum}_]+(?:[?!](?!=))?/, first) or return
      [name[0], *name.offset(0)]
    end

    # Gives TypeProf the text; false if it does not parse.
    def infer(text)
      return @parsed if @text == text
      @text = text
      @parsed = @service.update_rb_file(FILE, text)
    rescue StandardError
      # TypeProf stopped on the text: start anew, or it answers for a mix of two texts.
      @service = TypeProf::Core::Service.new({})
      @parsed = false
    end

    # Where a node's name is, if it has one.
    def name_of(node)
      return unless node.respond_to?(:name)
      return node.message_loc if node.is_a?(Prism::CallNode)
      node.respond_to?(:name_loc) ? node.name_loc : node.location
    end

    # The node whose name starts at an index of `text`, and the innermost scope that has a local
    # variable of that name.
    def named_at(text, index)
      queue = [[Prism.parse(text).value, []]]
      while (node, scopes = queue.shift)
        scopes = [node, *scopes] if node.respond_to?(:locals)
        if name_of(node)&.start_character_offset == index
          return node, scopes.find { _1.locals.include?(node.name) }
        end
        queue.concat(node.compact_child_nodes.map { [_1, scopes] })
      end
    end

    # The first node of `scope` that names its local variable `name`, not one of the same name inside,
    # and that the block takes.
    def first_in(scope, name)
      queue = scope ? scope.compact_child_nodes : []
      while (node = queue.shift)
        return node if node.respond_to?(:name) && node.name == name && yield(node)
        next if node.respond_to?(:locals) && node.locals.include?(name)
        queue.unshift(*node.compact_child_nodes)
      end
    end

    # The signatures TypeProf infers for a method the text defines.
    def signature_of(node, word)
      found = []
      @service.code_lens(FILE) { |range, type| found << type if range.first.lineno == node.location.start_line } if @parsed
      code("#{word}: #{found.first}") if found.size == 1
    end

    # What TypeProf knows after `receiver`, with the operator and the name being typed blanked.
    def members(text, stem, receiver, offset)
      rest = text[offset..].sub(/\A[\p{Alnum}_]*[?!]?/, "")
      return {} unless infer("#{stem.delete_suffix(receiver)} #{rest}")
      found = {}
      at = position(text, stem.size - receiver.size - 1)
      @service.completion(FILE, receiver, at) do |name, signature|
        label = name.to_s
        next if !label.match?(/\A[\p{Alpha}_]/) || label.end_with?("=") || label == "initialize"
        owner, singleton = signature.match(/\A([\w:]*)([.#])/).captures
        next if definition(owner.empty? ? "Object" : owner, name, singleton == ".")&.private?
        found[label] ||= [METHOD, signature]
      end
      found
    rescue StandardError
      {}
    end

    def analyze(code) = ReplTypeCompletor.analyze(code, binding: Object.new.instance_eval { binding })

    def reserved?(label) = ReplTypeCompletor::Result::RESERVED_WORDS.include?(label)

    def kind_of(label, receiver)
      return KEYWORD if !receiver && reserved?(label)
      return VARIABLE if label.start_with?("@", "$")
      label.match?(/\A[A-Z]/) ? CLASS : METHOD
    end

    # The files a `require` finds.
    def required(before, prefix)
      analyze(before)&.completion_candidates.to_a.map { [prefix + _1, METHOD, nil] }
    end

    # The names the text itself defines, each a `Known`.
    def names_in(text)
      found = {}
      method = ->(name, private, apart = false) do
        found[name.to_s] = Known.new(METHOD, private && found[name.to_s]&.private != false, apart)
      end
      symbols = ->(call) { call.arguments&.arguments.to_a.grep(Prism::SymbolNode).map(&:unescaped) }
      visit = lambda do |node, private|
        node.locals.each { found[_1.to_s] ||= Known.new(VARIABLE, nil, true) } if node.respond_to?(:locals)
        case node
        in Prism::DefNode then method[node.name, private, !node.receiver.nil?]
        in Prism::ClassNode | Prism::ModuleNode | Prism::ConstantWriteNode
          found[node.name.to_s] = Known.new(CLASS)
          # The members of `Struct.new(:a)` and `Data.define(:a)`.
          if node in { value: Prism::CallNode[receiver: { name: :Struct | :Data }, name: :new | :define] => call }
            symbols[call].each { method[_1, false] }
          end
        in Prism::CallNode[name: :private | :attr_reader | :attr_writer | :attr_accessor, receiver: nil]
          symbols[node].each { method[_1, private] }
          if node.name == :private
            private = true
            symbols[node].each { found[_1] = Known.new(METHOD, true) }
          end
        else
          if node.class.name.match?(/::(Instance|Class|Global)Variable\w*(Write|Target)Node\z/)
            found[node.name.to_s] = Known.new(VARIABLE)
          end
        end
        node.compact_child_nodes.each do |child|
          visit[child, private]
          # `private` alone holds to the end of the class, or to the next `public`.
          private = child.name != :public if child in Prism::CallNode[
            name: :private | :protected | :public, arguments: nil
          ]
        end
      end
      visit[Prism.parse(text).value, false]
      found
    end

    # The libraries the text requires, with those they need, by the names of their signatures.
    def libraries_of(text)
      loader = RBS::EnvironmentLoader.new(core_root: nil)
      text.scan(/^\s*require[ (]*["']([\w-]+)/) do |(name)|
        loader.add(library: name, version: nil) if loader.has_library?(library: name, version: nil)
      end
      loader.libs.map(&:name)
    end

    # The names that libraries define, as their signatures have them: `{ name => libraries }`.
    def library_names
      @library_names ||= Hash.new([]).tap do |found|
        $raw_rbs_env.declarations.each do |declaration|
          library = declaration.location.buffer.name.to_s[%r{/stdlib/([^/]+)/}, 1] or next
          queue = [declaration]
          while (entry = queue.shift)
            name = entry.respond_to?(:new_name) ? entry.new_name : entry.respond_to?(:name) && entry.name
            found[name.to_s.split("::").last] |= [library] if name
            queue.concat(entry.members) if entry.respond_to?(:members)
          end
        end
      end
    end

    # The constants that the libraries a site added define, `{ name => library }`: ./libraries.ts names
    # their files so.
    def site_constants
      @site_constants ||= $raw_rbs_env.declarations.filter_map do |declaration|
        library = declaration.location.buffer.name.to_s[%r{/([^/]+)/0/[^/]+\.site\.rbs\z}, 1]
        [declaration.name.to_s.delete_prefix("::")[/\A\w+/], library] if library
      end.to_h
    end

    # The class of a type as TypeProf shows it: an array literal is `[Integer, String]`, a hash
    # literal `{ a: Integer }`, a symbol `:a`.
    def class_of(type)
      case type
      when /\A\[/ then "Array"
      when /\A\{/ then "Hash"
      when /\A:/ then "Symbol"
      when "nil" then "NilClass"
      when "true" then "TrueClass"
      when "false" then "FalseClass"
      when "<Proc>" then "Proc"
      else type
      end
    end

    def type_name(name) = RBS::TypeName.parse(name).absolute!

    def definition(owner, method, singleton)
      return if owner.nil? || !$raw_rbs_env.class_decls.key?(type_name(owner))
      type = type_name(owner)
      (singleton ? @builder.build_singleton(type) : @builder.build_instance(type)).methods[method]
    rescue RBS::BaseError
      # A site's library may name a class or a module that no signature here has.
    end

    # What the signatures say of a class or a module, each of which may open it again.
    def class_comments(name)
      $raw_rbs_env.class_decls[type_name(name)]&.each_decl&.filter_map(&:comment) if name
    end

    # A type without the `::` before each name.
    def short(type) = type.gsub(/(?<![\w:])::(?=\w)/, "")

    def code(text) = "```ruby\n#{text}\n```"

    # The start of a documentation comment: whole paragraphs, some 800 characters.
    def prose(comments)
      text = comments&.first&.string&.gsub(/<!--.*?-->/m, "")
        &.gsub(/\[([^\]]*)\]\(rdoc-ref:[^)]*\)/, '\1')&.strip
      return "" if text.nil? || text.empty?
      kept = +""
      text.split(/\n{2,}/).each do |paragraph|
        break if !kept.empty? && kept.size + paragraph.size > 800
        kept << "\n\n" << paragraph
      end
      kept
    end

    def node(value)
      detail = case value
      when Prism::CallNode, Prism::DefNode, Prism::LocalVariableWriteNode, Prism::LocalVariableReadNode,
        Prism::ConstantReadNode, Prism::InstanceVariableReadNode, Prism::InstanceVariableWriteNode,
        Prism::RequiredParameterNode
        value.name
      when Prism::IntegerNode, Prism::FloatNode then value.value
      when Prism::StringNode, Prism::SymbolNode then value.unescaped.inspect
      end
      kind = value.class.name.delete_prefix("Ruby::Prism::").delete_suffix("Node")
      children = value.compact_child_nodes.map { node(_1) }
      {
        label: [kind, detail].compact.join(" "),
        range: range(value.location),
        **(children.empty? ? {} : { children: }),
      }
    end
  end
end

$pg_call = Playground.method(:answer).to_proc
