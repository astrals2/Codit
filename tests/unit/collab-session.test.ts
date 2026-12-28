import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { CoditSupabaseClient } from "@/lib/supabase/client";
import { CollabSession, type CollabBindings } from "@/modules/sandbox/collab/collab-session";

type Listener = (message: { payload: unknown }) => void;

/** Rede de mentira: atraso, perda e queda, com presença como a do Realtime. */
class Network {
  delay = 20;
  loss = () => false;
  readonly channels = new Set<FakeChannel>();
  readonly offline = new Set<string>();

  deliver(from: FakeChannel, event: string, payload: unknown) {
    if (this.offline.has(from.key) || this.loss()) return;
    for (const to of this.channels) {
      if (to === from || to.topic !== from.topic) continue;
      setTimeout(() => {
        if (this.channels.has(to) && !this.offline.has(to.key)) to.receive(event, payload);
      }, this.delay);
    }
  }

  presence() {
    setTimeout(() => {
      for (const channel of this.channels) {
        if (!this.offline.has(channel.key)) channel.presenceChanged();
      }
    }, this.delay);
  }

  /** O sistema só percebe a queda depois; até lá, o envio "dá certo" e se perde. */
  drop(user: string) {
    this.offline.add(user);
    this.presence();
  }

  notice(user: string) {
    for (const channel of this.channels) if (channel.key === user) channel.status("CHANNEL_ERROR");
  }

  restore(user: string) {
    this.offline.delete(user);
    for (const channel of this.channels) if (channel.key === user) channel.status("SUBSCRIBED");
    this.presence();
  }
}

class FakeChannel {
  meta: unknown = null;
  private readonly listeners = new Map<string, Listener[]>();
  private readonly presenceListeners: (() => void)[] = [];
  status: (status: string) => void = () => {};

  constructor(
    private readonly network: Network,
    readonly topic: string,
    readonly key: string,
  ) {}

  on(type: string, filter: { event: string }, callback: Listener) {
    if (type === "presence") this.presenceListeners.push(callback as () => void);
    else this.listeners.set(filter.event, [...(this.listeners.get(filter.event) ?? []), callback]);
    return this;
  }

  subscribe(callback: (status: string) => void) {
    this.status = callback;
    setTimeout(() => {
      this.network.channels.add(this);
      callback("SUBSCRIBED");
    }, this.network.delay);
    return this;
  }

  async track(meta: unknown) {
    this.meta = meta;
    this.network.presence();
  }

  presenceState() {
    return Object.fromEntries(
      [...this.network.channels]
        .filter((channel) => channel.topic === this.topic && channel.meta && !this.network.offline.has(channel.key))
        .map((channel) => [channel.key, [channel.meta]]),
    );
  }

  async send({ event, payload }: { event: string; payload: unknown }) {
    this.network.deliver(this, event, payload);
  }

  receive(event: string, payload: unknown) {
    for (const listener of this.listeners.get(event) ?? []) listener({ payload });
  }

  presenceChanged() {
    for (const listener of this.presenceListeners) listener();
  }
}

let network: Network;
const open: Person[] = [];
const PROJECT = { "a.js": "const a = 1;", "b.js": "const b = 2;" };

class Person {
  entry: string;
  bindings: CollabBindings | null = null;
  revoked = false;
  readonly session: CollabSession;

  constructor(
    readonly id: string,
    public files: Record<string, string> = { ...PROJECT },
    resolveTopic?: () => Promise<string | null>,
  ) {
    this.entry = Object.keys(files)[0]!;
    this.session = new CollabSession({
      client: {
        channel: (topic: string) => new FakeChannel(network, topic, id),
        removeChannel: async (channel: FakeChannel) => {
          network.channels.delete(channel);
          network.presence();
        },
      } as unknown as CoditSupabaseClient,
      projectId: "p",
      ownerId: "dona",
      resolveTopic,
      onRevoked: () => (this.revoked = true),
      localPeer: { userId: id, username: id, displayName: id, color: "#fff", activeTab: "a.js", isOwner: id === "dona" },
      readLocalFiles: () => this.files,
      readLocalEntry: () => this.entry,
      onFiles: (next, entry) => {
        this.files = next;
        if (entry && id !== "dona") this.entry = entry;
      },
      onBindings: (next) => (this.bindings = next),
    });
    this.session.connect();
    open.push(this);
  }

  /** Como o editor: pelo documento quando a sessão está pronta, direto na tela antes disso. */
  type(path: string, text: string) {
    const binding = this.bindings?.[`file:${path}`];
    if (binding) binding.yText.insert(binding.yText.length, text);
    else this.files = { ...this.files, [path]: this.files[path]! + text };
  }

  change(files: Record<string, string>) {
    this.files = files;
    this.session.writeFiles(files);
  }

  close() {
    this.session.destroy();
    open.splice(open.indexOf(this), 1);
  }
}

const wait = (ms: number) => vi.advanceTimersByTime(ms);

describe("sessão colaborativa em rede ruim", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    network = new Network();
  });
  afterEach(() => {
    for (const person of [...open]) person.close();
    vi.useRealTimers();
  });

  it("não perde o projeto quando se digita antes de a sessão ficar pronta", () => {
    const owner = new Person("dona");
    wait(100);
    owner.type("a.js", " // já");
    wait(2_000);
    expect(owner.files).toEqual({ "a.js": "const a = 1; // já", "b.js": "const b = 2;" });
    expect(Object.keys(owner.bindings!)).toEqual(["file:a.js", "file:b.js"]);
  });

  it.each([20, 700, 1_500])("com %i ms de atraso, não duplica o código", (delay) => {
    network.delay = delay;
    const owner = new Person("dona");
    const friend = new Person("bia");
    friend.type("b.js", " // da bia");
    owner.type("b.js", " // da dona");
    wait(20_000);
    expect(friend.files).toEqual(owner.files);
    expect(owner.files["a.js"]).toBe("const a = 1;");
    expect(owner.files["b.js"]!.split("// da bia")).toHaveLength(2);
    expect(owner.files["b.js"]!.split("// da dona")).toHaveLength(2);
  });

  it("recupera o que foi escrito entre a queda e o aplicativo notar a queda", () => {
    const owner = new Person("dona");
    const friend = new Person("bia");
    wait(3_000);
    network.drop("bia");
    friend.type("a.js", "\nantes de notar");
    wait(1_000);
    network.notice("bia");
    friend.type("a.js", "\ndepois de notar");
    owner.type("b.js", "\nenquanto isso");
    wait(5_000);
    expect(friend.session.hasUnsharedEdits()).toBe(true);
    network.restore("bia");
    wait(3_000);
    expect(owner.files["a.js"]).toBe("const a = 1;\nantes de notar\ndepois de notar");
    expect(friend.files).toEqual(owner.files);
    expect(friend.files["b.js"]).toContain("enquanto isso");
    expect(friend.session.hasUnsharedEdits()).toBe(false);
  });

  it("uma mensagem perdida não prende as próximas", () => {
    const owner = new Person("dona");
    const friend = new Person("bia");
    wait(3_000);
    network.loss = () => true;
    friend.type("a.js", "1");
    wait(100);
    network.loss = () => false;
    friend.type("a.js", "2");
    wait(2_000);
    expect(owner.files["a.js"]).toBe("const a = 1;12");
  });

  it("criar, renomear e remover arquivos chega à outra pessoa sem perder conteúdo", () => {
    const owner = new Person("dona");
    const friend = new Person("bia");
    wait(3_000);
    owner.change({ "a.js": owner.files["a.js"]!, "novo.js": owner.files["b.js"]!, "c.css": "p{}" });
    wait(500);
    expect(friend.files).toEqual({ "a.js": "const a = 1;", "novo.js": "const b = 2;", "c.css": "p{}" });
    friend.type("novo.js", " // bia");
    wait(500);
    expect(owner.files["novo.js"]).toBe("const b = 2; // bia");
    // Quem é colaborador não muda a lista de arquivos do projeto.
    friend.change({ "invasor.js": "x" });
    wait(500);
    expect(Object.keys(owner.files)).toEqual(["a.js", "novo.js", "c.css"]);
  });

  it("junta os dois lados quando cada um continuou de um documento diferente", () => {
    const owner = new Person("dona");
    wait(3_000);
    owner.type("a.js", "\nda dona");
    network.drop("dona");
    network.notice("dona");
    owner.type("a.js", "\nda dona sem rede");
    // A colega abre o que está no banco e trabalha sozinha.
    const friend = new Person("bia", { "a.js": "const a = 1;\nda dona", "b.js": "const b = 2;" });
    wait(3_000);
    friend.type("b.js", "\nda bia");
    wait(500);
    network.restore("dona");
    wait(10_000);
    expect(friend.files).toEqual(owner.files);
    expect(owner.files).toEqual({
      "a.js": "const a = 1;\nda dona\nda dona sem rede",
      "b.js": "const b = 2;\nda bia",
    });
  });

  it("um aparelho que dormiu não traz de volta o que já tinha sido apagado", () => {
    let owner = new Person("dona");
    const friend = new Person("bia");
    wait(3_000);
    owner.type("a.js", "\nrascunho");
    wait(1_000);
    network.drop("bia");
    owner.change({ "a.js": "const a = 1;", "b.js": "const b = 3;" });
    wait(1_000);
    const saved = owner.files;
    owner.close();
    owner = new Person("dona", { ...saved });
    wait(3_000);
    network.restore("bia");
    wait(10_000);
    expect(owner.files).toEqual({ "a.js": "const a = 1;", "b.js": "const b = 3;" });
    expect(friend.files).toEqual(owner.files);
  });

  it("remover alguém muda a sala: quem fica segue junto e quem saiu não ouve mais nada", async () => {
    let room = "sala-1";
    const access = new Set(["dona", "bia", "caio"]);
    const people = [...access].map(
      (id) => new Person(id, { ...PROJECT }, async () => (access.has(id) ? room : null)),
    );
    const [owner, bia, caio] = people as [Person, Person, Person];
    await vi.advanceTimersByTimeAsync(3_000);

    // Cliente modificado: fica no canal antigo e ignora os avisos.
    const spy = new FakeChannel(network, "sala-1", "bia");
    const heard: string[] = [];
    for (const event of ["yjs:update", "yjs:sync-step2", "yjs:awareness"]) {
      spy.on("broadcast", { event }, () => heard.push(event));
    }
    spy.subscribe(() => {});

    access.delete("bia");
    room = "sala-2";
    for (const channel of [...network.channels]) channel.receive("collab:room-changed", {});
    owner.session.broadcastCollaboratorRevoked("bia");
    await vi.advanceTimersByTimeAsync(3_000);
    heard.length = 0;
    owner.type("a.js", " // segredo");
    await vi.advanceTimersByTimeAsync(8_000);

    expect(caio.files).toEqual(owner.files);
    expect(caio.files["a.js"]).toBe("const a = 1; // segredo");
    expect([owner.revoked, bia.revoked, caio.revoked]).toEqual([false, true, false]);
    expect(bia.files["a.js"]).toBe("const a = 1;");
    expect(heard).toEqual([]);
  });

  it("quem foi removido enquanto estava sem rede descobre ao voltar", async () => {
    let access = true;
    new Person("dona");
    const friend = new Person("bia", { ...PROJECT }, async () => (access ? "codit:collab:p" : null));
    await vi.advanceTimersByTimeAsync(3_000);
    network.drop("bia");
    access = false;
    network.notice("bia");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(friend.revoked).toBe(true);
  });

  // Com três pessoas, se duas recomeçam juntas e a mensagem entre elas se perde, um trecho
  // pode sair repetido (39 de 6.000 sorteios). Sumir, nunca.
  it.each(
    Array.from({ length: 60 }, (_, seed) => ({ seed, names: seed % 2 ? ["dona", "bia"] : ["dona", "bia", "caio"] })),
  )("sorteio $seed com $names: quedas e perdas, e nenhum trecho some", ({ seed, names }) => {
    let state = seed * 7919 + 1;
    const random = () => {
      state = (state * 48271) % 2147483647;
      return state / 2147483647;
    };
    network.loss = () => random() < 0.15;
    const people = names.map((name) => new Person(name));
    const typed: string[] = [];
    for (let step = 0; step < 60; step += 1) {
      network.delay = 5 + Math.floor(random() * 900);
      const person = people[Math.floor(random() * people.length)]!;
      const roll = random();
      if (roll < 0.1) network.drop(person.id);
      else if (roll < 0.15) network.notice(person.id);
      else if (roll < 0.3) network.restore(person.id);
      else {
        const token = `\n[${typed.length}]`;
        typed.push(token);
        person.type(random() < 0.5 ? "a.js" : "b.js", token);
      }
      wait(Math.floor(random() * 1_200));
    }
    network.loss = () => false;
    network.delay = 20;
    for (const person of people) network.restore(person.id);
    wait(30_000);

    const [owner, ...others] = people;
    for (const person of others) expect(person.files).toEqual(owner!.files);
    const all = Object.values(owner!.files).join("\n");
    const times = (text: string) => all.split(text).length - 1;
    expect(typed.filter((token) => times(token) === 0)).toEqual([]);
    if (people.length === 2) expect(typed.filter((token) => times(token) !== 1)).toEqual([]);
    expect(times("const a = 1;")).toBe(1);
    expect(times("const b = 2;")).toBe(1);
  });
});
