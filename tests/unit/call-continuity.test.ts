import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  VoiceCallSessionManager,
  type VoiceCallSnapshot,
} from "@/modules/messaging/voice-call-manager";
import { createCallRealtimeChannel } from "@/modules/messaging/voice-call/voice-call-signaling";
import {
  fakeAudioStream,
  fakeCameraStream,
  FakeRtcNetwork,
} from "../helpers/fake-rtc";
import {
  createHubClient,
  flushRealtime,
  RealtimeHub,
} from "../helpers/realtime-hub";

vi.mock("@/modules/messaging/call-telemetry", async (original) => ({
  ...(await original<object>()),
  recordCallFailureEvent: vi.fn(),
  recordCallSessionSummary: vi.fn(),
}));

const CONVERSATION = "aaaaaaaa-0000-4000-8000-00000000000a";
const TOPIC = `codit:call:${CONVERSATION}`;
const USERS = {
  ana: "11111111-1111-4111-8111-111111111111",
  bia: "22222222-2222-4222-8222-222222222222",
  caio: "33333333-3333-4333-8333-333333333333",
} as const;
type UserName = keyof typeof USERS;

let hub: RealtimeHub;
let rtc: FakeRtcNetwork;
let managers: VoiceCallSessionManager[];

async function wait(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms);
  await flushRealtime();
}

interface Participant {
  device: string;
  manager: VoiceCallSessionManager;
  snapshot: () => VoiceCallSnapshot;
  onSuperseded: ReturnType<typeof vi.fn>;
  onDeclined: ReturnType<typeof vi.fn>;
}

function createParticipant(name: UserName, device: string = name): Participant {
  const client = createHubClient(hub, device, {
    functions: {
      invoke: async () => ({
        data: {
          iceServers: [
            {
              urls: `turn:${device}.test:3478`,
              username: "u",
              credential: "c",
            },
          ],
        },
        error: null,
      }),
    },
  });
  const onSuperseded = vi.fn();
  const onDeclined = vi.fn();
  const manager = new VoiceCallSessionManager({
    client,
    conversationId: CONVERSATION,
    conversationTitle: "Grupo de estudos",
    isGroup: true,
    localUser: {
      userId: USERS[name],
      username: name,
      fullName: name,
      avatarUrl: null,
    },
    allowedMemberIds: Object.values(USERS),
    onStateChange: () => undefined,
    onSuperseded,
    onDeclined,
  });
  managers.push(manager);
  return {
    device,
    manager,
    snapshot: () => manager.getSnapshot(),
    onSuperseded,
    onDeclined,
  };
}

/** Quem não está na chamada avisa a sala que não vai atender. */
async function decline(name: UserName, callId: string | null) {
  const channel = createCallRealtimeChannel(
    createHubClient(hub, `recusa-${name}`),
    CONVERSATION,
    USERS[name],
  );
  channel.subscribe();
  await wait();
  void channel.send({
    type: "broadcast",
    event: "call:declined",
    payload: { userId: USERS[name], callId },
  });
  await wait();
}

async function join(name: UserName, device?: string): Promise<Participant> {
  const participant = createParticipant(name, device);
  await participant.manager.start();
  await wait(100);
  return participant;
}

function names(participant: Participant): string[] {
  return participant
    .snapshot()
    .participants.map((entry) => entry.username)
    .sort();
}

/** Queda total de rede: sinalização e mídia. */
function dropNetwork(device: string) {
  hub.goOffline(device);
  rtc.goOffline(device);
}

function restoreNetwork(device: string) {
  hub.goOnline(device);
  rtc.goOnline(device);
}

describe("continuidade da chamada", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    hub = new RealtimeHub();
    rtc = new FakeRtcNetwork();
    managers = [];
    vi.stubGlobal("RTCPeerConnection", rtc.createConstructor());
    vi.stubGlobal("navigator", {
      onLine: true,
      mediaDevices: {
        getUserMedia: async (constraints: MediaStreamConstraints) =>
          constraints.video ? fakeCameraStream() : fakeAudioStream(),
      },
    });
  });

  afterEach(async () => {
    for (const manager of managers) {
      void manager.leaveCall();
    }
    await wait(1_000);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("conecta dois participantes e só abre canal privado", async () => {
    const ana = await join("ana");
    const bia = await join("bia");
    expect(names(ana)).toEqual(["ana", "bia"]);
    expect(names(bia)).toEqual(["ana", "bia"]);
    expect(rtc.hasMedia("ana", "bia")).toBe(true);
    expect(hub.joins.every((entry) => entry.private)).toBe(true);
  });

  it("não derruba o áudio quando só a sinalização de um lado cai", async () => {
    const ana = await join("ana");
    await join("bia");
    const before = rtc.open("ana");

    hub.goOffline("bia");
    await wait(60_000);
    expect(names(ana)).toEqual(["ana", "bia"]);
    expect(ana.snapshot().remoteAudioStreams.size).toBe(1);

    hub.goOnline("bia");
    await wait(20_000);
    expect(rtc.open("ana")).toEqual(before);
    expect(rtc.hasMedia("ana", "bia")).toBe(true);
  });

  // Repetido porque quem refaz a conexão primeiro depende de sorteio.
  it(
    "volta sozinha depois de uma queda longa de rede",
    { repeats: 12 },
    async () => {
      const ana = await join("ana");
      const bia = await join("bia");

      dropNetwork("bia");
      await wait(120_000);
      restoreNetwork("bia");
      await wait(40_000);

      expect(rtc.hasMedia("ana", "bia")).toBe(true);
      expect(names(ana)).toEqual(["ana", "bia"]);
      expect(names(bia)).toEqual(["ana", "bia"]);
    },
  );

  it(
    "refaz a rota em segundos quando só o caminho da mídia cai",
    { repeats: 12 },
    async () => {
      await join("ana");
      await join("bia");
      // Troca de rede: o caminho antigo morre, mas os dois seguem na sala.
      rtc.goOffline("bia");
      await wait(1_000);
      rtc.goOnline("bia");
      await wait(9_500);
      expect(rtc.hasMedia("ana", "bia")).toBe(true);
    },
  );

  it("recria a conexão que travou antes de sair do zero", async () => {
    await join("ana");
    rtc.jamNextConnection("bia");
    await join("bia");
    await wait(5_000);
    expect(rtc.hasMedia("ana", "bia")).toBe(false);
    await wait(10_000);
    expect(rtc.hasMedia("ana", "bia")).toBe(true);
    expect(rtc.open("bia")).toHaveLength(1);
  });

  it("refaz a oferta que se perdeu com a sinalização fora do ar", async () => {
    const ana = await join("ana");
    const bia = await join("bia");
    await wait(500);
    hub.goOffline("ana");
    void ana.manager.startCamera();
    await wait(30_000);
    expect(rtc.open("ana")[0]?.signalingState).toBe("have-local-offer");

    hub.goOnline("ana");
    await wait(20_000);
    expect(rtc.open("ana")[0]?.signalingState).toBe("stable");
    expect(rtc.hasMedia("ana", "bia")).toBe(true);
    expect(bia.snapshot().participants).toHaveLength(2);
  });

  it("refaz a conexão quando o outro lado criou uma nova", async () => {
    await join("ana");
    const bia = await join("bia");

    // Bia recria a conexão (o app voltou de um congelamento sem ela).
    const internals = bia.manager as unknown as {
      teardownPeer: (userId: string) => void;
      handlePresenceSync: () => void;
    };
    internals.teardownPeer(USERS.ana);
    internals.handlePresenceSync();
    await wait(30_000);
    expect(rtc.hasMedia("ana", "bia")).toBe(true);
  });

  it("tira da lista na hora quem desligou, sem recriar a conexão", async () => {
    const ana = await join("ana");
    const bia = await join("bia");
    void bia.manager.leaveCall();
    await wait(50);
    expect(names(ana)).toEqual(["ana"]);
    expect(rtc.open("ana")).toEqual([]);
  });

  it("tira da lista quem sumiu sem se despedir, depois da tolerância", async () => {
    const ana = await join("ana");
    await join("bia");
    hub.goOffline("bia");
    rtc.crash("bia");
    await wait(2_000);
    expect(names(ana)).toEqual(["ana", "bia"]);
    await wait(60_000);
    expect(names(ana)).toEqual(["ana"]);
    expect(rtc.open("ana")).toEqual([]);
  });

  it("reabre o canal quando o servidor o encerra", async () => {
    const ana = await join("ana");
    await join("bia");
    hub.closeChannel("ana", TOPIC);
    await wait(100);
    expect(names(ana)).toEqual(["ana", "bia"]);
    await wait(15_000);
    expect(hub.members(TOPIC).sort()).toEqual(["ana", "bia"]);
    expect(rtc.hasMedia("ana", "bia")).toBe(true);

    // A sala continua viva: quem chega depois é visto por todos.
    const caio = await join("caio");
    expect(names(ana)).toEqual(["ana", "bia", "caio"]);
    expect(names(caio)).toEqual(["ana", "bia", "caio"]);
  });

  it("passa a chamada para o aparelho que entrou por último", async () => {
    const phone = await join("ana", "anaphone");
    const bia = await join("bia");
    const desktop = await join("ana", "anadesktop");
    expect(phone.onSuperseded).toHaveBeenCalledTimes(1);
    expect(desktop.onSuperseded).not.toHaveBeenCalled();

    void phone.manager.leaveCall();
    await wait(20_000);
    expect(names(bia)).toEqual(["ana", "bia"]);
    expect(rtc.hasMedia("bia", "anadesktop")).toBe(true);
  });

  it("aceita sair e entrar de novo em seguida", async () => {
    const ana = await join("ana");
    const bia = await join("bia");
    void bia.manager.leaveCall();
    const again = createParticipant("bia");
    await again.manager.start();
    await wait(20_000);
    expect(names(ana)).toEqual(["ana", "bia"]);
    expect(names(again)).toEqual(["ana", "bia"]);
    expect(rtc.hasMedia("ana", "bia")).toBe(true);
  });

  it("só desiste quando todos os outros recusaram esta chamada", async () => {
    const ana = await join("ana");
    await decline("bia", ana.manager.callId);
    expect(ana.onDeclined).not.toHaveBeenCalled();
    await decline("caio", "outra-chamada");
    expect(ana.onDeclined).not.toHaveBeenCalled();
    await decline("caio", ana.manager.callId);
    expect(ana.onDeclined).toHaveBeenCalledTimes(1);
  });

  it("ignora a recusa quando alguém já atendeu", async () => {
    const ana = await join("ana");
    await join("bia");
    await decline("bia", ana.manager.callId);
    await decline("caio", ana.manager.callId);
    expect(ana.onDeclined).not.toHaveBeenCalled();
  });

  it("sabe quem já está na sala antes de decidir se toca", async () => {
    const ana = createParticipant("ana");
    await ana.manager.start();
    const alone = ana.manager.whenRosterKnown(2_500);
    await wait(2_600);
    await expect(alone).resolves.toBe(false);

    const bia = createParticipant("bia");
    await bia.manager.start();
    const accompanied = bia.manager.whenRosterKnown(2_500);
    await wait(50);
    await expect(accompanied).resolves.toBe(true);
  });
});
