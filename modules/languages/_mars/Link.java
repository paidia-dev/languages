import java.io.File;
import org.teavm.backend.javascript.JSModuleType;
import org.teavm.tooling.ConsoleTeaVMToolLog;
import org.teavm.tooling.TeaVMProblemRenderer;
import org.teavm.tooling.TeaVMTargetType;
import org.teavm.tooling.TeaVMTool;
import org.teavm.vm.TeaVMOptimizationLevel;

/**
 * Compiles a class and what it uses to JavaScript with TeaVM: {@code Link <directory> <file> <class>}.
 *
 * <p>{@code strict} keeps Java's own checks, which TeaVM leaves out otherwise: without them a
 * simulator that reads past an array goes on with a wrong value.
 */
class Link {
    public static void main(String[] args) throws Exception {
        var log = new ConsoleTeaVMToolLog(false);
        var tool = new TeaVMTool();
        tool.setTargetDirectory(new File(args[0]));
        tool.setTargetFileName(args[1]);
        tool.setMainClass(args[2]);
        tool.setTargetType(TeaVMTargetType.JAVASCRIPT);
        tool.setJsModuleType(JSModuleType.COMMON_JS);
        tool.setStrict(true);
        tool.setObfuscated(true);
        // A read waits for the page, in the middle of the simulated program.
        tool.setAsyncEnabled(true);
        tool.setAssertionsRemoved(true);
        tool.setOptimizationLevel(TeaVMOptimizationLevel.ADVANCED);
        tool.setLog(log);
        tool.generate();
        var problems = tool.getProblemProvider();
        TeaVMProblemRenderer.describeProblems(tool.getDependencyInfo().getCallGraph(), problems, log);
        if (!problems.getSevereProblems().isEmpty()) {
            System.exit(1);
        }
    }
}
