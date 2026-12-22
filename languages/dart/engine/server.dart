// Dart's own language server, for a worker: the analysis server of the SDK with the files in memory
// and JSON-RPC messages passed as text. Compiled by modules/languages/_dart/engine.nix, driven by
// ../lsp.ts.
//
// The SDK's own entry (`dart language-server`) also starts the package manager, the debugger's
// service and analytics, which a browser cannot run. This one starts the server alone.
//
// ignore_for_file: implementation_imports
import 'dart:async';
import 'dart:convert';
import 'dart:js_interop';

import 'package:analysis_server/lsp_protocol/protocol.dart' as lsp;
import 'package:analysis_server/src/analytics/analytics_manager.dart'
    show AnalyticsManager;
import 'package:analysis_server/src/legacy_analysis_server.dart'
    show AnalysisServerOptions;
import 'package:analysis_server/src/lsp/channel/lsp_channel.dart'
    show LspServerCommunicationChannel;
import 'package:analysis_server/src/lsp/lsp_analysis_server.dart'
    show LspAnalysisServer;
import 'package:analysis_server/src/server/crash_reporting_attachments.dart'
    show CrashReportingAttachmentsBuilder;
import 'package:analysis_server/src/services/correction/assist_internal.dart'
    show registerBuiltInAssistGenerators;
import 'package:analysis_server/src/services/correction/fix_internal.dart'
    show registerBuiltInFixGenerators;
import 'package:analysis_server/src/session_logger/session_logger.dart'
    show SessionLogger;
import 'package:analyzer/file_system/memory_file_system.dart'
    show MemoryResourceProvider;
import 'package:analyzer/instrumentation/instrumentation.dart'
    show InstrumentationService;
import 'package:analyzer/src/dart/analysis/byte_store.dart'
    show MemoryByteStore;
import 'package:analyzer/src/generated/sdk.dart' show DartSdkManager;
import 'package:linter/src/rules.dart' show registerLintRules;
import 'package:path/path.dart' as p;
import 'package:unified_analytics/unified_analytics.dart' show NoOpAnalytics;

/// The page's end of the server, a message at a time.
class _Channel extends LspServerCommunicationChannel {
  final _input = StreamController<lsp.Message>();
  final _closed = Completer<void>();
  final JSFunction _output;

  _Channel(this._output);

  void receive(String text) => _input.add(
    lsp.Message.fromJson(jsonDecode(text) as Map<String, Object?>),
  );

  void _send(lsp.Message message) =>
      _output.callAsFunction(null, jsonEncode(message.toJson()).toJS);

  @override
  Future<void> get closed => _closed.future;

  @override
  Future<void> close() async {
    if (!_closed.isCompleted) _closed.complete();
  }

  @override
  StreamSubscription<void> listen(
    void Function(lsp.Message message) onMessage, {
    Function? onError,
    void Function()? onDone,
  }) => _input.stream.listen(onMessage, onError: onError, onDone: onDone);

  @override
  void sendNotification(lsp.NotificationMessage message) => _send(message);

  @override
  void sendRequest(lsp.RequestMessage message) => _send(message);

  @override
  void sendResponse(lsp.ResponseMessage message) => _send(message);
}

/// The server, which also tells the page of a text without problems, where the SDK's stays silent:
/// the page waits for what a text has.
class _Server extends LspAnalysisServer {
  _Server(
    super.channel,
    super.baseResourceProvider,
    super.options,
    super.sdkManager,
    super.analyticsManager,
    super.crashReportingAttachmentsBuilder,
    super.instrumentationService,
    super.sessionLogger,
  ) : super(providedByteStore: MemoryByteStore());

  @override
  void publishDiagnostics(String path, List<lsp.Diagnostic> errors) {
    if (errors.isNotEmpty) return super.publishDiagnostics(path, errors);
    sendLspNotification(
      lsp.NotificationMessage(
        method: lsp.Method.textDocument_publishDiagnostics,
        params: lsp.PublishDiagnosticsParams(
          uri: uriConverter.toClientUri(path),
          diagnostics: const [],
        ),
        jsonrpc: lsp.jsonRpcVersion,
      ),
    );
  }
}

/// Starts a server on `files`, a JSON object of texts by path, the SDK's libraries under `/sdk`
/// among them. What it sends goes to `output`; it takes messages by the function it answers.
JSFunction _start(String files, JSFunction output) {
  final provider = MemoryResourceProvider(context: p.posix);
  (jsonDecode(files) as Map<String, Object?>).forEach((path, text) {
    provider.getFile(path).writeAsStringSync(text as String);
  });
  registerLintRules();
  registerBuiltInAssistGenerators();
  registerBuiltInFixGenerators();
  final channel = _Channel(output);
  _Server(
    channel,
    provider,
    AnalysisServerOptions(),
    DartSdkManager('/sdk'),
    AnalyticsManager(const NoOpAnalytics()),
    CrashReportingAttachmentsBuilder.empty,
    InstrumentationService.NULL_SERVICE,
    SessionLogger(),
  );
  return channel.receive.toJS;
}

@JS('dartServer')
external set _dartServer(JSFunction start);

void main() {
  _dartServer = _start.toJS;
}
