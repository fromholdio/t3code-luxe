import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import {
  ClaudeSettings,
  CommandId,
  ProjectId,
  ProviderInstanceId,
  ScheduledTaskUpsertInput,
  ThreadId,
} from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import * as ScheduledTaskService from "../scheduledTasks/ScheduledTaskService.ts";
import * as ManagedPolicy from "../policy/ManagedPolicy.ts";
import * as SecretRequests from "../secrets/SecretRequests.ts";
import * as ManagedProjectFolders from "../project/ManagedProjectFolders.ts";
import * as Scheduler from "../scheduling/Scheduler.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as ClaudeAdapter from "./Adapters/ClaudeAdapter.ts";
import * as EffectWorker from "./EffectWorker.ts";
import * as IdAllocator from "@t3tools/provider-core/server/IdAllocator";
import * as McpProviderSessions from "@t3tools/provider-core/server/McpProviderSessions";
import * as Orchestrator from "./Orchestrator.ts";
import * as ProviderAdapterRegistry from "./ProviderAdapterRegistry.ts";
import * as ThreadLaunchService from "./ThreadLaunchService.ts";
import * as ProviderReplayHarness from "../../testkit/ProviderReplayHarness.ts";
import { checkpointWorkspace } from "@t3tools/provider-testing/replayWorkspace";

const sessionId = "automatic-delivery-session";
const settings = Schema.decodeSync(ClaudeSettings)({});
const decodeScheduledTask = Schema.decodeEffect(ScheduledTaskUpsertInput);
const modelSelection = {
  instanceId: ProviderInstanceId.make("claudeAgent"),
  model: "claude-sonnet-4-6",
};

const unexpectedLaunch = () => Effect.die("A thread-bound task must not launch a new thread");
const unexpectedSecret = () => Effect.die("This scheduled task uses no secrets");
const layerScheduledTasks = ScheduledTaskService.layer.pipe(
  Layer.provide(
    Layer.succeed(ThreadLaunchService.ThreadLaunchService, {
      launch: unexpectedLaunch,
      checkWorktreeBase: unexpectedLaunch,
      isNonGitProject: unexpectedLaunch,
      childWorktreeRepositories: unexpectedLaunch,
      resolveClientWorkspaceStrategy: unexpectedLaunch,
      retryPreparation: unexpectedLaunch,
      prepareRun: unexpectedLaunch,
    }),
  ),
  Layer.provide(ManagedPolicy.layerTest()),
  Layer.provide(
    Layer.succeed(ManagedProjectFolders.ManagedProjectFolders, {
      scratchRoot: Effect.die("Unexpected scratch root lookup"),
      settledScratchRoot: Effect.die("Unexpected scratch root lookup"),
      ensureScratchProject: Effect.die("Unexpected scratch project"),
      isScratchProject: () => Effect.succeed(false),
      folderForThread: () => Effect.die("Unexpected thread folder lookup"),
      namedProjectsRoot: "/projects",
      createNamedProject: () => Effect.die("Unexpected project creation"),
    }),
  ),
  Layer.provide(
    Layer.succeed(SecretRequests.SecretRequests, {
      answer: unexpectedSecret,
      savedRef: unexpectedSecret,
      consume: unexpectedSecret,
      saveToFile: unexpectedSecret,
      savePasted: unexpectedSecret,
    }),
  ),
  Layer.provide(Layer.mergeAll(NodeCrypto.layer, Scheduler.layer, SqlitePersistence.layerMemory)),
);

it.effect("opens Claude with the effort a thread-bound scheduled run takes from its thread", () =>
  Effect.scoped(
    Effect.gen(function* () {
      const cwd = yield* checkpointWorkspace("claude-scheduled-effort");
      const opened: ClaudeAdapter.ClaudeAgentSdkQueryOpenInput[] = [];
      const adapter = yield* ClaudeAdapter.makeClaudeAdapter({
        instanceId: modelSelection.instanceId,
        settings,
        environment: {},
        attachmentsDir: cwd,
        fileSystem: yield* FileSystem.FileSystem,
        path: yield* Path.Path,
        random: yield* SecureRandom.SecureRandom,
        idAllocator: yield* IdAllocator.IdAllocatorV2,
        queryRunner: {
          allocateSessionId: Effect.succeed(sessionId),
          open: (input) =>
            Effect.sync(() => {
              opened.push(input);
              return {
                messages: Stream.never,
                offer: () => Effect.void,
                setModel: () => Effect.void,
                renameSession: () => Effect.void,
                applyFlagSettings: () => Effect.void,
                setPermissionMode: () => Effect.void,
                backgroundTasks: () => Effect.succeed(false),
                mcpServerStatus: Effect.succeed([]),
                readMcpResource: () => Effect.die("unexpected MCP resource read"),
                callMcpTool: () => Effect.die("unexpected MCP tool call"),
                mcpAuthenticate: () => Effect.die("unexpected MCP sign-in"),
                mcpSubmitOAuthCallbackUrl: () => Effect.die("unexpected MCP sign-in"),
                reconnectMcpServer: () => Effect.die("unexpected MCP reconnect"),
                listPermissionRules: Effect.die("unexpected permission rules read"),
                stopTask: () => Effect.void,
                interrupt: Effect.void,
                close: Effect.void,
              };
            }),
          forkSession: () => Effect.die("unused"),
          subagentLaunchToolUseId: () => Effect.succeed(null),
          subagentModel: () => Effect.succeed(null),
          assertComplete: Effect.void,
        },
      });
      // "low" is offered by claude-sonnet-4-6 and is neither its default nor remapped.
      const threadSelection = { ...modelSelection, options: [{ id: "effort", value: "low" }] };
      const storedSelection = { ...modelSelection, options: [{ id: "effort", value: "medium" }] };
      yield* Effect.gen(function* () {
        const orchestrator = yield* Orchestrator.OrchestratorV2;
        const worker = yield* EffectWorker.OrchestrationEffectWorkerV2;
        const threadId = ThreadId.make("thread:scheduled-effort");
        const projectId = ProjectId.make("project:scheduled-effort");
        yield* orchestrator.dispatch({
          type: "thread.create",
          commandId: CommandId.make("create"),
          threadId,
          projectId,
          title: "Scheduled effort",
          modelSelection: threadSelection,
          runtimeMode: "full-access",
          interactionMode: "default",
          branch: null,
          worktreePath: cwd,
          createdBy: "user",
          creationSource: "web",
        });
        yield* Effect.gen(function* () {
          const service = yield* ScheduledTaskService.ScheduledTaskService;
          const { task } = yield* service.upsert(
            yield* decodeScheduledTask({
              title: "Status check",
              prompt: "Check the build.",
              enabled: false,
              schedule: { type: "interval", everyMs: 60_000 },
              projectId,
              threadId,
              workspaceStrategy: { type: "root" },
              modelSelection: storedSelection,
              runtimeMode: "full-access",
              interactionMode: "default",
            }),
          );
          const ran = yield* service.runNow({ id: task.id });
          assert.equal(ran.task.lastRunStatus, "succeeded");
        }).pipe(Effect.provide(layerScheduledTasks));
        yield* worker.drain();
        const projection = yield* orchestrator.getThreadProjection(threadId);
        assert.deepStrictEqual(projection.runs[0]?.modelSelection, threadSelection);
        assert.equal(opened.length, 1);
        assert.equal(opened[0]?.options.effort, "low");
      }).pipe(
        Effect.provide(
          ProviderReplayHarness.layerWithRegistry(
            { name: "claude-scheduled-effort" },
            ProviderAdapterRegistry.layerSingle(adapter),
            { runEffectWorker: false },
          ),
        ),
      );
    }).pipe(
      Effect.provide(
        Layer.mergeAll(IdAllocator.layer, McpProviderSessions.layer).pipe(
          Layer.provideMerge(Layer.mergeAll(NodeServices.layer, NodeCrypto.layer)),
        ),
      ),
    ),
  ),
);
