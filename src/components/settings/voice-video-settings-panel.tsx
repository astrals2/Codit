"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CameraSettings } from "@/components/settings/camera-settings";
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
  type MediaDeviceOption,
} from "@/modules/settings/voice-settings";
import { translateForScreen } from "@/modules/i18n/i18n-service";

type MicTestState = "idle" | "starting" | "running";

export function VoiceVideoSettingsPanel() {
  const { t } = useI18n();
  const defaultOption = { value: "", label: t("audioDeviceList.systemDefault") };
  const canConnect = useFeatureFlag("coditConnect");
  const prefs = voicePrefsStore.useValue();
  const [inputs, setInputs] = useState<MediaDeviceOption[]>([]);
  const [outputs, setOutputs] = useState<MediaDeviceOption[]>([]);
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
      setDeviceError(translateForScreen("voiceVideoSettings.couldNotListTheAudioDevices"));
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
      setDeviceError(t("voiceVideoSettings.thisBrowserDoesNotAllowMicrophone"));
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
        t("voiceVideoSettings.couldNotUseTheMicrophoneCheck"),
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
      setDeviceError(t("voiceVideoSettings.couldNotPlayTheTestSound"));
    }
  }

  return (
    <div className="space-y-5">
      <SettingsPanel
        title={t("settingsCatalog.voiceAndVideo")}
        description={t("voiceVideoSettings.settingsApplyToThisDeviceAnd")}
        actions={
          <SecondaryButton
            onClick={() => voicePrefsStore.reset()}
            disabled={isDefaultVoicePrefs(prefs)}
          >
            {t("voiceVideoSettings.restoreDefaults")}
          </SecondaryButton>
        }
      >
        <SettingsGroupTitle>{t("voiceVideoSettings.devices")}</SettingsGroupTitle>
        {canConnect ? (
          <ButtonLink href="/conectar" variant="secondary" className="self-start">
            {t("connect.phone.settingsLink")}
          </ButtonLink>
        ) : null}
        <div className="grid gap-3 lg:grid-cols-2">
          <SelectRow
            label={t("voiceVideoSettings.microphone")}
            value={prefs.inputDeviceId}
            options={[
              defaultOption,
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
            label={t("audioDeviceList.soundOutput")}
            value={prefs.outputDeviceId}
            disabled={!outputSelectable}
            description={
              outputSelectable
                ? undefined
                : t("voiceVideoSettings.thisBrowserDoesNotLetYou")
            }
            options={[
              defaultOption,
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
            {t("voiceVideoSettings.deviceNamesOnlyShowUpAfter")}
          </p>
        ) : null}

        <CameraSettings />

        <SettingsGroupTitle>{t("voiceVideoSettings.volume")}</SettingsGroupTitle>
        <div className="grid gap-3 lg:grid-cols-2">
          <SliderRow
            label={t("voiceVideoSettings.microphoneVolume")}
            description={t("voiceVideoSettings.above100MakesYourVoiceLouder")}
            value={prefs.inputVolume}
            min={VOICE_VOLUME_MIN}
            max={VOICE_VOLUME_MAX}
            onChange={(inputVolume) => voicePrefsStore.update({ inputVolume })}
          />
          <SliderRow
            label={t("voiceVideoSettings.callVolume")}
            description={t("voiceVideoSettings.above100MakesTheOthersLouder")}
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
                {t("voiceVideoSettings.stopTest")}
              </SecondaryButton>
            ) : (
              <SecondaryButton
                onClick={() => void startMicTest()}
                disabled={testState === "starting"}
              >
                {testState === "starting" ? t("callPlus.code.opening") : t("voiceVideoSettings.testMicrophone")}
              </SecondaryButton>
            )}
            <SecondaryButton onClick={() => void playOutputTest()}>
              {t("voiceVideoSettings.testOutput")}
            </SecondaryButton>
          </div>
          <div
            role="meter"
            aria-label={t("connect.phone.level")}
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
        title={t("voiceVideoSettings.soundProcessing")}
        description={t("voiceVideoSettings.improvesHowYourVoiceSoundsTurn")}
      >
        <div className="grid gap-3 lg:grid-cols-2">
          <ToggleRow
            label={t("voiceVideoSettings.echoCancellation")}
            description={t("voiceVideoSettings.keepsYourVoiceFromComingBack")}
            checked={prefs.echoCancellation}
            onChange={(echoCancellation) =>
              voicePrefsStore.update({ echoCancellation })
            }
          />
          <ToggleRow
            label={t("voiceVideoSettings.noiseSuppression")}
            description={t("voiceVideoSettings.reducesKeyboardFanAndBackgroundNoise")}
            checked={prefs.noiseSuppression}
            onChange={(noiseSuppression) =>
              voicePrefsStore.update({ noiseSuppression })
            }
          />
          <ToggleRow
            label={t("voiceVideoSettings.automaticGainControl")}
            description={t("voiceVideoSettings.keepsYourVoiceAtASteady")}
            checked={prefs.autoGainControl}
            onChange={(autoGainControl) =>
              voicePrefsStore.update({ autoGainControl })
            }
          />
          <ToggleRow
            label={t("voiceVideoSettings.joinCallsWithTheMicrophoneMuted")}
            description={t("voiceVideoSettings.youUnmuteWhenYouWantTo")}
            checked={prefs.joinMuted}
            onChange={(joinMuted) => voicePrefsStore.update({ joinMuted })}
          />
        </div>
      </SettingsPanel>
    </div>
  );
}
