"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  SelectRow,
  SecondaryButton,
  SettingsGroupTitle,
  SettingsPanel,
  SliderRow,
  ToggleRow,
} from "@/components/settings/settings-controls";
import { ButtonLink } from "@/components/ui/button";
import { useFeatureFlag } from "@/lib/use-feature-flag";
import { useI18n } from "@/modules/i18n/i18n-provider";
import {
  applyMicrophoneGain,
  isDefaultVoicePrefs,
  listAudioDevices,
  openMicrophone,
  supportsOutputDeviceSelection,
  VOICE_VOLUME_MAX,
  VOICE_VOLUME_MIN,
  voicePrefsStore,
  type AudioDeviceOption,
} from "@/modules/settings/voice-settings";

const DEFAULT_OPTION = { value: "", label: "Padrão do sistema" } as const;

type MicTestState = "idle" | "starting" | "running";

export function VoiceVideoSettingsPanel() {
  const { t } = useI18n();
  const canConnect = useFeatureFlag("coditConnect");
  const prefs = voicePrefsStore.useValue();
  const [inputs, setInputs] = useState<AudioDeviceOption[]>([]);
  const [outputs, setOutputs] = useState<AudioDeviceOption[]>([]);
  const [labelsHidden, setLabelsHidden] = useState(false);
  const [deviceError, setDeviceError] = useState<string | null>(null);
  const [testState, setTestState] = useState<MicTestState>("idle");
  const [micLevel, setMicLevel] = useState(0);
  const stopTestRef = useRef<(() => void) | null>(null);
  const outputSelectable = supportsOutputDeviceSelection();

  const refreshDevices = useCallback(async () => {
    try {
      const devices = await listAudioDevices();
      setInputs(devices.inputs);
      setOutputs(devices.outputs);
      setLabelsHidden(devices.labelsHidden);
    } catch {
      setDeviceError("Não foi possível listar os dispositivos de áudio.");
    }
  }, []);

  useEffect(() => {
    // Atualização assíncrona da lista de dispositivos (inclui hot-plug).
    const timer = window.setTimeout(() => void refreshDevices(), 0);
    const mediaDevices =
      typeof navigator !== "undefined" ? navigator.mediaDevices : undefined;
    mediaDevices?.addEventListener?.("devicechange", refreshDevices);
    return () => {
      window.clearTimeout(timer);
      mediaDevices?.removeEventListener?.("devicechange", refreshDevices);
    };
  }, [refreshDevices]);

  const stopMicTest = useCallback(() => {
    stopTestRef.current?.();
    stopTestRef.current = null;
    setTestState("idle");
    setMicLevel(0);
  }, []);

  useEffect(() => () => stopTestRef.current?.(), []);

  async function startMicTest() {
    setDeviceError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setDeviceError("Este navegador não permite acessar o microfone.");
      return;
    }

    setTestState("starting");
    try {
      const prefs = voicePrefsStore.read();
      const raw = await openMicrophone(navigator.mediaDevices, prefs);
      const stream = applyMicrophoneGain(raw, prefs.inputVolume);
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
      const samples = new Uint8Array(analyser.fftSize);
      let frame = 0;

      const tick = () => {
        analyser.getByteTimeDomainData(samples);
        let sum = 0;
        for (const sample of samples) {
          const centered = (sample - 128) / 128;
          sum += centered * centered;
        }
        const rms = Math.sqrt(sum / samples.length);
        setMicLevel(Math.min(100, Math.round(rms * 220)));
        frame = window.requestAnimationFrame(tick);
      };
      tick();

      stopTestRef.current = () => {
        window.cancelAnimationFrame(frame);
        for (const track of stream.getTracks()) {
          track.stop();
        }
        for (const track of raw.getTracks()) {
          track.stop();
        }
        void context.close().catch(() => undefined);
      };
      setTestState("running");
      void refreshDevices();
    } catch {
      stopMicTest();
      setDeviceError(
        "Não foi possível usar o microfone. Verifique a permissão do navegador ou do sistema.",
      );
    }
  }

  async function playOutputTest() {
    setDeviceError(null);
    try {
      const context = new AudioContext();
      const withSink = context as AudioContext & {
        setSinkId?: (id: string) => Promise<void>;
      };
      if (prefs.outputDeviceId && typeof withSink.setSinkId === "function") {
        await withSink.setSinkId(prefs.outputDeviceId).catch(() => undefined);
      }
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.frequency.value = 523.25;
      gain.gain.value = 0.18 * (prefs.outputVolume / 100);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start();
      oscillator.stop(context.currentTime + 0.6);
      oscillator.onended = () => void context.close().catch(() => undefined);
    } catch {
      setDeviceError("Não foi possível reproduzir o som de teste.");
    }
  }

  return (
    <div className="space-y-5">
      <SettingsPanel
        title="Voz e vídeo"
        description="Ajustes valem para este aparelho e mudam na hora, inclusive durante uma chamada."
        actions={
          <SecondaryButton
            onClick={() => voicePrefsStore.reset()}
            disabled={isDefaultVoicePrefs(prefs)}
          >
            Restaurar padrões
          </SecondaryButton>
        }
      >
        <SettingsGroupTitle>Dispositivos</SettingsGroupTitle>
        {canConnect ? (
          <ButtonLink href="/conectar" variant="secondary" className="self-start">
            {t("connect.phone.settingsLink")}
          </ButtonLink>
        ) : null}
        <div className="grid gap-3 lg:grid-cols-2">
          <SelectRow
            label="Microfone"
            value={prefs.inputDeviceId}
            options={[
              DEFAULT_OPTION,
              ...inputs
                .filter((device) => device.deviceId !== "default")
                .map((device) => ({
                  value: device.deviceId,
                  label: device.label,
                })),
            ]}
            onChange={(inputDeviceId) =>
              voicePrefsStore.update({ inputDeviceId })
            }
          />
          <SelectRow
            label="Saída de áudio"
            value={prefs.outputDeviceId}
            disabled={!outputSelectable}
            description={
              outputSelectable
                ? undefined
                : "Este navegador não permite escolher a saída. Use o seletor do sistema."
            }
            options={[
              DEFAULT_OPTION,
              ...outputs
                .filter((device) => device.deviceId !== "default")
                .map((device) => ({
                  value: device.deviceId,
                  label: device.label,
                })),
            ]}
            onChange={(outputDeviceId) =>
              voicePrefsStore.update({ outputDeviceId })
            }
          />
        </div>
        {labelsHidden ? (
          <p className="text-xs text-[var(--text-secondary)]">
            Os nomes dos dispositivos só aparecem depois de liberar o microfone.
            Use &quot;Testar microfone&quot; para conceder acesso.
          </p>
        ) : null}

        <SettingsGroupTitle>Volume</SettingsGroupTitle>
        <div className="grid gap-3 lg:grid-cols-2">
          <SliderRow
            label="Volume do microfone"
            description="Acima de 100% amplifica sua voz para os outros participantes."
            value={prefs.inputVolume}
            min={VOICE_VOLUME_MIN}
            max={VOICE_VOLUME_MAX}
            onChange={(inputVolume) => voicePrefsStore.update({ inputVolume })}
          />
          <SliderRow
            label="Volume das chamadas"
            description="Acima de 100% amplifica a voz dos outros participantes."
            value={prefs.outputVolume}
            min={VOICE_VOLUME_MIN}
            max={VOICE_VOLUME_MAX}
            onChange={(outputVolume) =>
              voicePrefsStore.update({ outputVolume })
            }
          />
        </div>

        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/40 px-3.5 py-3">
          <div className="flex items-center gap-2">
            {testState === "running" ? (
              <SecondaryButton onClick={stopMicTest}>
                Parar teste
              </SecondaryButton>
            ) : (
              <SecondaryButton
                onClick={() => void startMicTest()}
                disabled={testState === "starting"}
              >
                {testState === "starting" ? "Abrindo..." : "Testar microfone"}
              </SecondaryButton>
            )}
            <SecondaryButton onClick={() => void playOutputTest()}>
              Testar saída
            </SecondaryButton>
          </div>
          <div
            role="meter"
            aria-label="Nível do microfone"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={micLevel}
            className="h-2 min-w-32 flex-1 overflow-hidden rounded-full bg-[var(--border-subtle)]"
          >
            <div
              className="h-full rounded-full bg-[var(--status-voice)] transition-[width] duration-75"
              style={{ width: `${micLevel}%` }}
            />
          </div>
        </div>
        {deviceError ? (
          <p
            role="alert"
            className="text-xs font-medium text-[var(--status-error)]"
          >
            {deviceError}
          </p>
        ) : null}
      </SettingsPanel>

      <SettingsPanel
        title="Processamento de áudio"
        description="Melhore a qualidade da sua voz. Desative se usar um microfone profissional."
      >
        <div className="grid gap-3 lg:grid-cols-2">
          <ToggleRow
            label="Cancelamento de eco"
            description="Evita que sua voz volte pelos alto-falantes."
            checked={prefs.echoCancellation}
            onChange={(echoCancellation) =>
              voicePrefsStore.update({ echoCancellation })
            }
          />
          <ToggleRow
            label="Supressão de ruído"
            description="Reduz teclado, ventilador e barulho de fundo."
            checked={prefs.noiseSuppression}
            onChange={(noiseSuppression) =>
              voicePrefsStore.update({ noiseSuppression })
            }
          />
          <ToggleRow
            label="Controle automático de ganho"
            description="Mantém o volume da sua voz estável. Desative para ajustar o volume manualmente."
            checked={prefs.autoGainControl}
            onChange={(autoGainControl) =>
              voicePrefsStore.update({ autoGainControl })
            }
          />
          <ToggleRow
            label="Entrar em chamadas com o microfone mudo"
            description="Você ativa o microfone quando quiser falar."
            checked={prefs.joinMuted}
            onChange={(joinMuted) => voicePrefsStore.update({ joinMuted })}
          />
        </div>
      </SettingsPanel>
    </div>
  );
}
