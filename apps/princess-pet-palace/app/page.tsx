"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CameraMagic } from "./camera-magic";
import {
  POST_NARRATION_PAUSE_MS,
  MOVEMENT_CAMERA_GRACE_MS,
  ROYAL_PLAYER_NAME,
  SUCCESS_ADVANCE_DELAY_MS,
  TRY_AGAIN_DELAY_MS,
  canUsePalaceHomeButton,
  canInteractWithRoom,
  canReplayInstruction,
  countPetTap,
  createJourney,
  getLetterChoiceFeedback,
  getPrincessCoachCue,
  getRoomInstructionCues,
  getRoyalPlayerLabels,
  remainingNarrationHoldMs,
  shouldAcceptPoseCompletion,
  type CountChallenge,
  type GameScreen,
  type JourneyRoom,
  type LetterChallenge,
  type MoveChallenge,
  type PrincessCoachCue,
} from "./game-model";
import { AI_VOICE_DISCLOSURE, faqItems } from "./seo-content";
import {
  FRIENDLY_SPEECH_SETTINGS,
  STATIC_NARRATION_PLAYBACK_RATE,
  getNarrationCue,
  pickFriendlyVoice,
  type NarrationCue,
} from "./speech-guide";

type FeedbackKind = "success" | "try" | null;

const cheers = [
  { title: "Palace magic!", cueId: "cheer-palace-magic" },
  { title: "You found it!", cueId: "cheer-you-found-it" },
  { title: "Wonderful!", cueId: "cheer-wonderful" },
  { title: "Sparkle power!", cueId: "cheer-sparkle-power" },
];

const royalPlayer = getRoyalPlayerLabels();

export default function Home() {
  const [screen, setScreen] = useState<GameScreen>("home");
  const [journey, setJourney] = useState<JourneyRoom[]>([]);
  const [roomIndex, setRoomIndex] = useState(0);
  const [soundOn, setSoundOn] = useState(true);
  const [feedbackTitle, setFeedbackTitle] = useState("");
  const [feedback, setFeedback] = useState("");
  const [feedbackKind, setFeedbackKind] = useState<FeedbackKind>(null);
  const [coachOverride, setCoachOverride] = useState<PrincessCoachCue | null>(null);
  const [selectedPets, setSelectedPets] = useState<number[]>([]);
  const [countNarrating, setCountNarrating] = useState(false);
  const [instructionPlaying, setInstructionPlaying] = useState(false);
  const [highlightedChoiceIndex, setHighlightedChoiceIndex] = useState<number | null>(null);
  const [lastChoice, setLastChoice] = useState<string | null>(null);
  const [moveSeconds, setMoveSeconds] = useState<number | null>(null);
  const [movementStarting, setMovementStarting] = useState(false);
  const [movementListening, setMovementListening] = useState(false);
  const [movementFallbackReady, setMovementFallbackReady] = useState(false);
  const [movementPoseProgress, setMovementPoseProgress] = useState(0);
  const [joinedPets, setJoinedPets] = useState<string[]>([]);
  const [sparkleStreak, setSparkleStreak] = useState(0);
  const advanceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const movementTimer = useRef<ReturnType<typeof setInterval> | null>(null);
  const movementFallbackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioContext = useRef<AudioContext | null>(null);
  const narrationAudio = useRef<HTMLAudioElement | null>(null);
  const narrationRun = useRef(0);
  const narrationCompletion = useRef<(() => void) | null>(null);

  const room = journey[roomIndex];
  const completedRooms = roomIndex;
  const journeyProgress = journey.length > 1 ? Math.round((roomIndex / (journey.length - 1)) * 100) : 0;

  const stopNarration = useCallback((completePending = false) => {
    narrationRun.current += 1;
    const pendingCompletion = narrationCompletion.current;
    narrationCompletion.current = null;
    const audio = narrationAudio.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    if (completePending) pendingCompletion?.();
  }, []);

  const speak = useCallback(
    (input: NarrationCue | readonly NarrationCue[], force = false, onComplete?: () => void, onCueStart?: (cue: NarrationCue, index: number) => void) => {
      if ((!soundOn && !force) || typeof window === "undefined") {
        onComplete?.();
        return;
      }
      const cues = Array.isArray(input) ? [...input] : [input];
      if (cues.length === 0) {
        onComplete?.();
        return;
      }

      narrationRun.current += 1;
      const runId = narrationRun.current;
      narrationCompletion.current = onComplete ?? null;
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();

      const audio = narrationAudio.current ?? new Audio();
      narrationAudio.current = audio;
      audio.pause();

      const finishRun = () => {
        if (runId !== narrationRun.current) return;
        const completion = narrationCompletion.current;
        narrationCompletion.current = null;
        completion?.();
      };

      const speakWithDeviceVoice = (index: number) => {
        if (runId !== narrationRun.current) return;
        if (index >= cues.length) {
          finishRun();
          return;
        }
        if (!("speechSynthesis" in window)) {
          finishRun();
          return;
        }
        onCueStart?.(cues[index], index);
        const utterance = new SpeechSynthesisUtterance(cues[index].text);
        const friendlyVoice = pickFriendlyVoice(window.speechSynthesis.getVoices());
        if (friendlyVoice) {
          utterance.voice = friendlyVoice;
          utterance.lang = friendlyVoice.lang;
        } else {
          utterance.lang = "en-US";
        }
        utterance.rate = FRIENDLY_SPEECH_SETTINGS.rate;
        utterance.pitch = FRIENDLY_SPEECH_SETTINGS.pitch;
        utterance.volume = FRIENDLY_SPEECH_SETTINGS.volume;
        utterance.onend = () => speakWithDeviceVoice(index + 1);
        utterance.onerror = finishRun;
        window.speechSynthesis.speak(utterance);
      };

      const playCue = (index: number) => {
        if (runId !== narrationRun.current) return;
        if (index >= cues.length) {
          finishRun();
          return;
        }
        onCueStart?.(cues[index], index);
        let fellBack = false;
        const fallBackOnce = () => {
          if (fellBack) return;
          fellBack = true;
          speakWithDeviceVoice(index);
        };
        audio.onended = () => playCue(index + 1);
        audio.onerror = fallBackOnce;
        audio.src = cues[index].src;
        audio.playbackRate = STATIC_NARRATION_PLAYBACK_RATE;
        audio.load();
        void audio.play().catch(fallBackOnce);
      };

      playCue(0);
    },
    [soundOn],
  );

  const playTone = useCallback(
    (kind: "sparkle" | "tap" | "soft") => {
      if (!soundOn || typeof window === "undefined") return;
      const AudioContextClass =
        window.AudioContext ??
        (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextClass) return;

      const context = audioContext.current ?? new AudioContextClass();
      audioContext.current = context;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const start = context.currentTime;
      const frequencies = kind === "sparkle" ? [523, 659, 784] : kind === "tap" ? [330, 392] : [247, 220];

      oscillator.type = kind === "soft" ? "sine" : "triangle";
      oscillator.frequency.setValueAtTime(frequencies[0], start);
      frequencies.slice(1).forEach((frequency, index) => {
        oscillator.frequency.setValueAtTime(frequency, start + (index + 1) * 0.09);
      });
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(kind === "tap" ? 0.09 : 0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.34);
      oscillator.connect(gain);
      gain.connect(context.destination);
      oscillator.start(start);
      oscillator.stop(start + 0.36);
    },
    [soundOn],
  );

  const clearTimers = useCallback(() => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    if (movementTimer.current) clearInterval(movementTimer.current);
    if (movementFallbackTimer.current) clearTimeout(movementFallbackTimer.current);
    advanceTimer.current = null;
    movementTimer.current = null;
    movementFallbackTimer.current = null;
  }, []);

  useEffect(() => {
    return () => {
      clearTimers();
      stopNarration();
    };
  }, [clearTimers, stopNarration]);

  const resetRoomState = () => {
    setSelectedPets([]);
    setCountNarrating(false);
    setInstructionPlaying(false);
    setHighlightedChoiceIndex(null);
    setLastChoice(null);
    setMoveSeconds(null);
    setMovementStarting(false);
    setMovementListening(false);
    setMovementFallbackReady(false);
    setMovementPoseProgress(0);
    setFeedbackTitle("");
    setFeedback("");
    setFeedbackKind(null);
    setCoachOverride(null);
  };

  const beginMovementListening = () => {
    if (movementFallbackTimer.current) clearTimeout(movementFallbackTimer.current);
    setMovementListening(true);
    setMovementFallbackReady(false);
    setMovementPoseProgress(0);
    movementFallbackTimer.current = setTimeout(() => {
      setMovementFallbackReady(true);
      movementFallbackTimer.current = null;
    }, MOVEMENT_CAMERA_GRACE_MS);
  };

  const revealMovementFallback = () => {
    if (movementFallbackTimer.current) clearTimeout(movementFallbackTimer.current);
    movementFallbackTimer.current = null;
    setMovementFallbackReady(true);
  };

  const playRoomInstruction = (targetRoom: JourneyRoom, includeWelcome = false, force = false) => {
    const roomCues = getRoomInstructionCues(targetRoom);
    const cues = includeWelcome ? [getNarrationCue("stella-welcome"), ...roomCues] : roomCues;
    setInstructionPlaying(true);
    setHighlightedChoiceIndex(null);
    if (targetRoom.kind === "move") {
      if (movementFallbackTimer.current) clearTimeout(movementFallbackTimer.current);
      movementFallbackTimer.current = null;
      setMovementListening(false);
      setMovementFallbackReady(false);
      setMovementPoseProgress(0);
    }
    speak(cues, force, () => {
      setInstructionPlaying(false);
      setHighlightedChoiceIndex(null);
      if (targetRoom.kind === "move") beginMovementListening();
    }, (cue) => {
      if (targetRoom.challenge.type !== "letter") return;
      const choiceIndex = targetRoom.challenge.choices.findIndex((choice) => cue.id === `animal-${choice.name}`);
      setHighlightedChoiceIndex(choiceIndex >= 0 ? choiceIndex : null);
    });
  };

  const startGame = () => {
    clearTimers();
    const nextJourney = createJourney();
    setJourney(nextJourney);
    setRoomIndex(0);
    setJoinedPets([]);
    setSparkleStreak(0);
    resetRoomState();
    setScreen("journey");
    playRoomInstruction(nextJourney[0], true);
  };

  const goHome = () => {
    clearTimers();
    stopNarration();
    setScreen("home");
    setJourney([]);
    setRoomIndex(0);
    resetRoomState();
  };

  const finishRoom = (pet?: string) => {
    clearTimers();
    const feedbackStartedAt = Date.now();
    const cheer = cheers[(roomIndex + sparkleStreak) % cheers.length];
    const completedRoom = journey[roomIndex];
    const learningRecap = completedRoom?.successMessage ?? cheer.title;
    setFeedbackTitle(cheer.title);
    setFeedback(learningRecap);
    setFeedbackKind("success");
    setMovementListening(false);
    setMovementFallbackReady(false);
    setMovementPoseProgress(0);
    setCoachOverride(null);
    setSparkleStreak((value) => value + 1);
    if (pet) setJoinedPets((current) => [...current, pet]);
    playTone("sparkle");
    const advanceAfterNarration = () => {
      const remainingHold = remainingNarrationHoldMs(SUCCESS_ADVANCE_DELAY_MS, Date.now() - feedbackStartedAt);
      advanceTimer.current = setTimeout(() => {
        const nextIndex = roomIndex + 1;
        if (nextIndex >= journey.length) {
          setScreen("celebrate");
          setFeedbackTitle("");
          setFeedback("");
          setFeedbackKind(null);
          speak(getNarrationCue("stella-grand-ballroom"));
          return;
        }

        setRoomIndex(nextIndex);
        resetRoomState();
        setInstructionPlaying(true);
        window.setTimeout(() => {
          playRoomInstruction(journey[nextIndex]);
        }, 220);
      }, remainingHold);
    };
    speak(
      completedRoom ? [completedRoom.narration.success, getNarrationCue(cheer.cueId)] : getNarrationCue(cheer.cueId),
      false,
      advanceAfterNarration,
    );
  };

  const tryAnother = (choiceId: string, cue: PrincessCoachCue, title: string, message: string) => {
    if (advanceTimer.current) clearTimeout(advanceTimer.current);
    const feedbackStartedAt = Date.now();
    setLastChoice(choiceId);
    setFeedbackTitle(title);
    setFeedback(message);
    setFeedbackKind("try");
    setCoachOverride(cue);
    playTone("soft");
    if (room) {
      speak(room.narration.tryAgain, false, () => {
        const remainingHold = remainingNarrationHoldMs(TRY_AGAIN_DELAY_MS, Date.now() - feedbackStartedAt);
        advanceTimer.current = setTimeout(() => {
          setLastChoice(null);
          setFeedbackTitle("");
          setFeedback("");
          setFeedbackKind(null);
          setCoachOverride(null);
        }, remainingHold);
      });
    }
  };

  const handleLetterChoice = (challenge: LetterChallenge, choiceIndex: number) => {
    if (!canInteractWithRoom({ instructionPlaying, feedbackActive: feedbackKind !== null, turnNarrating: false })) return;
    const choice = challenge.choices[choiceIndex];
    if (choice.letter === challenge.answer) finishRoom(choice.emoji);
    else {
      const feedback = getLetterChoiceFeedback(challenge, choiceIndex);
      tryAnother(
        `${challenge.id}-${choiceIndex}`,
        { visual: feedback.visual, ariaLabel: feedback.ariaLabel },
        feedback.title,
        feedback.message,
      );
    }
  };

  const handlePetTap = (challenge: CountChallenge, petIndex: number) => {
    if (!canInteractWithRoom({ instructionPlaying, feedbackActive: feedbackKind !== null, turnNarrating: countNarrating })) return;
    const result = countPetTap(selectedPets, petIndex, challenge.total);
    if (result.selected === selectedPets) return;
    setSelectedPets(result.selected);
    setCountNarrating(true);
    setCoachOverride({
      visual: `👸 → ${result.spokenNumber}`,
      ariaLabel: `The princess counts ${result.spokenNumber}`,
    });
    playTone("tap");
    speak(getNarrationCue(result.narrationCueId), false, () => {
      if (result.complete) {
        advanceTimer.current = setTimeout(() => finishRoom(challenge.animal), POST_NARRATION_PAUSE_MS);
      } else {
        setCountNarrating(false);
        setCoachOverride(null);
      }
    });
  };

  const startMovement = (challenge: MoveChallenge) => {
    if (moveSeconds !== null || movementStarting) return;
    setMovementListening(false);
    setMovementFallbackReady(false);
    setMovementPoseProgress(0);
    if (movementFallbackTimer.current) clearTimeout(movementFallbackTimer.current);
    movementFallbackTimer.current = null;
    setMovementStarting(true);
    playTone("tap");
    speak(getNarrationCue(`${challenge.id}-start`), false, () => {
      setMovementStarting(false);
      setMoveSeconds(challenge.seconds);
      let remaining = challenge.seconds;
      movementTimer.current = setInterval(() => {
        remaining -= 1;
        setMoveSeconds(remaining);
        if (remaining > 0 && remaining <= 3) speak(getNarrationCue(`number-${remaining}`));
        if (remaining <= 0) {
          clearTimers();
          advanceTimer.current = setTimeout(() => finishRoom(challenge.rewardAnimal), POST_NARRATION_PAUSE_MS);
        }
      }, 1000);
    });
  };

  const completePoseMovement = (challenge: MoveChallenge) => {
    if (!shouldAcceptPoseCompletion({
      instructionFinished: movementListening,
      poseMatched: true,
      fallbackRunning: moveSeconds !== null || movementStarting,
      alreadyComplete: feedbackKind === "success",
    })) return;

    setMovementListening(false);
    finishRoom(challenge.rewardAnimal);
  };

  const replayInstruction = () => {
    if (!room || !canReplayInstruction({ instructionPlaying, feedbackActive: feedbackKind !== null, movementStarting, turnNarrating: countNarrating })) return;
    playRoomInstruction(room, false, true);
  };

  const toggleSound = () => {
    const next = !soundOn;
    setSoundOn(next);
    if (!next) stopNarration(true);
    // A cue that replaces a pending narration would lose its completion callback and lock the room.
    if (next) window.setTimeout(() => { if (!narrationCompletion.current) speak(getNarrationCue("sound-on"), true); }, 100);
  };

  const uniquePartyPets = useMemo(() => [...new Set(joinedPets)], [joinedPets]);

  return (
    <main className={`game-shell screen-${screen}`}>
      <div className="ambient-world" aria-hidden="true">
        <span className="ambient-sparkle sparkle-one">✦</span>
        <span className="ambient-sparkle sparkle-two">✧</span>
        <span className="ambient-sparkle sparkle-three">✦</span>
        <span className="ambient-cloud cloud-a">☁</span>
        <span className="ambient-cloud cloud-b">☁</span>
      </div>

      <header className="topbar">
        {canUsePalaceHomeButton(screen) ? (
          <button className="brand" type="button" onClick={goHome} aria-label="Go to Princess Pet Palace home">
            <span className="brand-mark" aria-hidden="true">♛</span>
            <span className="brand-name">Princess Pet Palace</span>
          </button>
        ) : (
          <div className="brand brand-static" aria-label="Princess Pet Palace">
            <span className="brand-mark" aria-hidden="true">♛</span>
            <span className="brand-name">Princess Pet Palace</span>
          </div>
        )}

        <div className="topbar-actions">
          {screen === "journey" && (
            <div className="magic-counter" aria-label={`${completedRooms} stars collected`}>
              <span aria-hidden="true">★</span>
              <strong>{completedRooms}<small> / {journey.length}</small></strong>
            </div>
          )}
          <button className="icon-button" type="button" onClick={toggleSound} aria-label={soundOn ? "Turn sound off" : "Turn sound on"}>
            <span aria-hidden="true">{soundOn ? "🔊" : "🔇"}</span>
          </button>
        </div>
      </header>

      {screen === "home" && (
        <section className="home-stage" aria-labelledby="game-title">
          <div className="hero-card">
            <div className="hero-copy">
              <p className="eyebrow"><span aria-hidden="true">✨</span> Stella&apos;s princess adventure</p>
              <h1 id="game-title">Stella, open the palace doors</h1>
              <p className="hero-lede">Tap the pictures and follow your princess friend through six magical rooms—no reading needed.</p>
              <div className="mobile-royal-invite" data-testid="mobile-royal-invite" aria-label="The princess says hi to Stella and is ready to play">
                <span className="mobile-invite-princess" aria-hidden="true">👸</span>
                <span className="mobile-invite-bubble"><strong>{royalPlayer.greeting}</strong><small aria-hidden="true">👋 ✨ 🐾</small></span>
              </div>
              <button className="primary-button" type="button" onClick={startGame} data-testid="start-game" aria-label={`${ROYAL_PLAYER_NAME}, play with the princess`}>
                <span className="button-sparkle" aria-hidden="true">▶</span>
                <span>Play with the princess</span>
                <span className="button-arrow" aria-hidden="true">→</span>
              </button>
              <div className="adventure-facts" aria-label="Six short rooms in about four playful minutes">
                <span><strong>6</strong><small>short rooms</small></span>
                <span><strong>3</strong><small>royal skills</small></span>
                <span><strong>≈ 4</strong><small>playful minutes</small></span>
              </div>
              <div className="quest-preview" data-testid="adventure-guide" aria-label="Six-room adventure: letters, counting, and movement">
                <span><b aria-hidden="true">🌸</b><i><strong>Letter Garden</strong><small>Listen for first sounds</small></i></span>
                <span><b aria-hidden="true">🐾</b><i><strong>Pet Parade</strong><small>Count one by one</small></i></span>
                <span><b aria-hidden="true">🎀</b><i><strong>Royal Gym</strong><small>Balance and big movement</small></i></span>
              </div>
            </div>

            <div className="hero-world" aria-hidden="true">
              <div className="moon-glow" />
              <div className="palace">
                <span className="palace-flag">♥</span>
                <span className="palace-wing wing-left" />
                <span className="palace-main"><i /><i /><i /></span>
                <span className="palace-wing wing-right" />
              </div>
              <div className="hero-path" />
              <span className="hero-character princess">👸</span>
              <span className="hero-hello">{royalPlayer.greeting}<small aria-hidden="true">👋 ✨</small></span>
              <span className="hero-character bunny">🐰</span>
              <span className="hero-character kitten">🐱</span>
              <span className="hero-character unicorn">🦄</span>
              <span className="floating-star star-a">★</span>
              <span className="floating-star star-b">★</span>
              <span className="floating-star star-c">★</span>
            </div>
          </div>
          <p className="grownup-note"><span aria-hidden="true">🔊</span> {AI_VOICE_DISCLOSURE} They begin after the first tap. No ads, accounts, or tracking.</p>
          <details className="grownup-guide" data-testid="grownup-guide">
            <summary>
              <span className="guide-icon" aria-hidden="true">♡</span>
              <span className="guide-summary-copy">
                <strong>For grown-ups</strong>
                <small>Learning goals and adding to the home screen</small>
              </span>
              <span className="guide-plus" aria-hidden="true">+</span>
            </summary>
            <div className="guide-content">
              <p className="guide-intro">Six playful rooms build early skills in short, repeatable turns—without ads, accounts, purchases, or third-party tracking.</p>
              <div className="guide-grid">
                {faqItems.map((item) => (
                  <article key={item.question}>
                    <h2>{item.question}</h2>
                    <p>{item.answer}</p>
                  </article>
                ))}
              </div>
              <p className="install-tip"><span aria-hidden="true">♛</span> Tip: use your browser&apos;s <strong>Add to Home Screen</strong> option for a one-tap Princess Pet Palace icon.</p>
            </div>
          </details>
        </section>
      )}

      {screen === "journey" && room && (
        <section className="journey-stage" aria-labelledby="game-title">
          <nav className="journey-map" aria-label={`Palace journey, room ${roomIndex + 1} of ${journey.length}`}>
            <div className="journey-track" aria-hidden="true"><span style={{ width: `${journeyProgress}%` }} /></div>
            {journey.map((journeyRoom, index) => (
              <div className={`map-stop ${index < roomIndex ? "complete" : index === roomIndex ? "current" : "upcoming"}`} key={journeyRoom.id} aria-current={index === roomIndex ? "step" : undefined}>
                <span className="map-icon" aria-hidden="true">{index < roomIndex ? "★" : journeyRoom.icon}</span>
                <span className="map-label">{index === roomIndex ? journeyRoom.label : index + 1}</span>
              </div>
            ))}
          </nav>

          <div className={`activity-card activity-${room.kind} state-${feedbackKind ?? "playing"} ${instructionPlaying ? "instruction-playing" : ""}`} data-state={feedbackKind ?? "playing"} aria-busy={feedbackKind === "success" || instructionPlaying}>
            <div className="room-heading">
              <div className="room-identity">
                <p className="room-number">Room {roomIndex + 1} of {journey.length}</p>
                <p className="activity-kicker">{room.label}</p>
              </div>
              <div className="room-actions">
                <div className="skill-chip" aria-label={`Practicing ${room.skillLabel}`}>
                  <span aria-hidden="true">{room.skillIcon}</span>
                  <span><small>Practicing</small><strong>{room.skillLabel}</strong></span>
                </div>
                <button className="hear-button" type="button" onClick={replayInstruction} disabled={!canReplayInstruction({ instructionPlaying, feedbackActive: feedbackKind !== null, movementStarting, turnNarrating: countNarrating })} aria-label="Hear the instruction again">
                  <span className="hear-rings" aria-hidden="true">🔊</span><span>Hear it</span>
                </button>
              </div>
            </div>

            <div className="guidance-row">
              <PrincessCoach room={room} feedbackKind={feedbackKind} override={coachOverride} listening={instructionPlaying} />
              <div className="learning-banner" aria-label={`Royal mission: ${room.learningGoal}`}>
                <span className="mission-icon" aria-hidden="true">{room.icon}</span>
                <span><small>Royal mission</small><strong>{room.learningGoal}</strong></span>
                <span className="mission-listen" aria-hidden="true">♫</span>
              </div>
            </div>

            <div className="room-content">
              {room.kind === "letter" && <LetterRoom room={room} lastChoice={lastChoice} highlightedChoiceIndex={highlightedChoiceIndex} disabled={!canInteractWithRoom({ instructionPlaying, feedbackActive: feedbackKind !== null, turnNarrating: false })} onChoose={handleLetterChoice} />}
              {room.kind === "count" && <CountRoom room={room} selectedPets={selectedPets} disabled={!canInteractWithRoom({ instructionPlaying, feedbackActive: feedbackKind !== null, turnNarrating: countNarrating })} onTap={handlePetTap} />}
              {room.kind === "move" && <MoveRoom key={room.id} room={room} seconds={moveSeconds} starting={movementStarting || instructionPlaying} listening={movementListening} fallbackReady={movementFallbackReady} poseProgress={movementPoseProgress} disabled={feedbackKind === "success"} onStart={startMovement} onPoseMatched={completePoseMovement} onFallbackNeeded={revealMovementFallback} onPoseProgress={setMovementPoseProgress} />}
            </div>

            <div className="party-rail" aria-label={`${uniquePartyPets.length} royal pets have joined your party`}>
              <span className="party-princess" aria-hidden="true">👸</span>
              <div className="party-pets" aria-hidden="true">
                {uniquePartyPets.length === 0 ? <span className="empty-party">Who will join?</span> : uniquePartyPets.map((pet, index) => <span key={`${pet}-${index}`}>{pet}</span>)}
              </div>
              <span className="party-label">{royalPlayer.party}</span>
            </div>
          </div>

          <div className={`feedback-toast ${feedbackKind ?? ""}`} role="status" aria-live="assertive" aria-atomic="true" data-testid="room-feedback">
            {feedback && <><span className="feedback-icon feedback-princess" aria-hidden="true">👸</span><span className="feedback-copy"><strong>{feedbackTitle}</strong><small>{feedback}</small></span></>}
          </div>
        </section>
      )}

      {screen === "celebrate" && (
        <section className="celebration-stage" aria-labelledby="game-title">
          <div className="celebration-card">
            <div className="confetti" aria-hidden="true"><span>★</span><span>✦</span><span>●</span><span>★</span><span>✦</span><span>●</span></div>
            <p className="eyebrow"><span aria-hidden="true">👑</span> Stella&apos;s grand ballroom</p>
            <div className="finale-party" aria-hidden="true">
              <span>👸</span>
              {(uniquePartyPets.length ? uniquePartyPets : ["🐰", "🐱", "🦄"]).map((pet, index) => <span key={`${pet}-${index}`}>{pet}</span>)}
            </div>
            <div className="finale-stars" aria-label={`${journey.length} stars collected`}>{journey.map((_, index) => <span key={index} aria-hidden="true">★</span>)}</div>
            <div className="royal-title" aria-label={royalPlayer.celebration}><span aria-hidden="true">♛</span><span><small>Palace Learning Star</small><strong>{royalPlayer.title}</strong></span></div>
            <h1 id="game-title">Stella, the palace is sparkling!</h1>
            <p className="celebration-copy">You found letters, counted every pet, and completed the royal moves.</p>
            <div className="skill-summary" aria-label="Skills practiced in this adventure">
              <span><b aria-hidden="true">🔤</b><strong>Letter sounds</strong></span>
              <span><b aria-hidden="true">🔢</b><strong>Counting</strong></span>
              <span><b aria-hidden="true">🤸‍♀️</b><strong>Big movement</strong></span>
            </div>
            <div className="finale-actions">
              <button className="primary-button" type="button" onClick={startGame} data-testid="play-again" aria-label="Stella, play another palace adventure"><span aria-hidden="true">↻</span><span>Play again</span></button>
            </div>
          </div>
        </section>
      )}

      <footer><span aria-hidden="true">♡</span> Made for little learners and big imaginations <span aria-hidden="true">♡</span></footer>
    </main>
  );
}

function PrincessCoach({ room, feedbackKind, override, listening }: { room: JourneyRoom; feedbackKind: FeedbackKind; override: PrincessCoachCue | null; listening: boolean }) {
  const cue = override ?? getPrincessCoachCue(room, feedbackKind, listening);
  return (
    <div className={`princess-coach coach-${feedbackKind ?? "playing"}`} data-testid="princess-coach" aria-label={cue.ariaLabel}>
      <span className="coach-princess" aria-hidden="true">👸</span>
      <span className="coach-bubble" aria-hidden="true"><strong>{cue.visual}</strong></span>
    </div>
  );
}

function LetterRoom({ room, lastChoice, highlightedChoiceIndex, disabled, onChoose }: { room: JourneyRoom; lastChoice: string | null; highlightedChoiceIndex: number | null; disabled: boolean; onChoose: (challenge: LetterChallenge, index: number) => void }) {
  const challenge = room.challenge as LetterChallenge;
  return (
    <div className="activity-body letter-room">
      <div className="prompt-lockup">
        <span className="letter-orb" aria-hidden="true">{challenge.answer}</span>
        <div><h1 id="game-title">{room.prompt}</h1><p>Tap the animal whose name begins with <strong>{challenge.answer}</strong>.</p></div>
      </div>
      <div className="animal-choices">
        {challenge.choices.map((choice, index) => {
          const choiceId = `${challenge.id}-${index}`;
          return (
            <button className={`animal-choice ${lastChoice === choiceId ? "not-this-one" : ""} ${highlightedChoiceIndex === index ? "choice-speaking" : ""}`} type="button" key={choiceId} onClick={() => onChoose(challenge, index)} disabled={disabled} aria-label={`${choice.name}, starts with ${choice.letter}`}>
              <span className="choice-emoji" aria-hidden="true">{choice.emoji}</span>
              <span className="choice-name">{choice.name}</span>
              {lastChoice === choiceId && <span className="choice-letter revealed" aria-hidden="true">{choice.letter}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function CountRoom({ room, selectedPets, disabled, onTap }: { room: JourneyRoom; selectedPets: number[]; disabled: boolean; onTap: (challenge: CountChallenge, index: number) => void }) {
  const challenge = room.challenge as CountChallenge;
  return (
    <div className="activity-body count-room">
      <div className="count-heading"><div><h1 id="game-title">{room.prompt}</h1><p>They&apos;ll wear a tiny crown when counted.</p></div><div className="count-badge" aria-live="polite"><strong>{selectedPets.length}</strong><span>of {challenge.total}</span></div></div>
      <div className={`pet-meadow pets-${challenge.total}`} aria-label={`${challenge.total} ${challenge.animalName} to count`}>
        {Array.from({ length: challenge.total }, (_, index) => {
          const selectedPosition = selectedPets.indexOf(index);
          const counted = selectedPosition >= 0;
          return (
            <button className={`count-pet pet-position-${index + 1} ${counted ? "counted" : ""}`} type="button" key={index} onClick={() => onTap(challenge, index)} disabled={disabled} aria-label={`${challenge.animalSingular} ${index + 1}${counted ? `, counted as ${selectedPosition + 1}` : ", not counted yet"}`}>
              <span className="pet-emoji" aria-hidden="true">{challenge.animal}</span>
              {counted && <span className="count-crown" aria-hidden="true">♛</span>}
              {counted && <span className="count-number" aria-hidden="true">{selectedPosition + 1}</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function MoveRoom({ room, seconds, starting, listening, fallbackReady, poseProgress, disabled, onStart, onPoseMatched, onFallbackNeeded, onPoseProgress }: { room: JourneyRoom; seconds: number | null; starting: boolean; listening: boolean; fallbackReady: boolean; poseProgress: number; disabled: boolean; onStart: (challenge: MoveChallenge) => void; onPoseMatched: (challenge: MoveChallenge) => void; onFallbackNeeded: () => void; onPoseProgress: (progress: number) => void }) {
  const challenge = room.challenge as MoveChallenge;
  const progress = seconds === null ? poseProgress : ((challenge.seconds - seconds) / challenge.seconds) * 100;
  return (
    <div className="activity-body move-room">
      <CameraMagic challengeId={challenge.id} detectionEnabled={listening && seconds === null && !starting && !disabled} onPoseMatched={() => onPoseMatched(challenge)} onFallbackNeeded={onFallbackNeeded} onPoseProgress={onPoseProgress} />
      <div className="move-coach">
        <div className={`move-visual ${seconds !== null && seconds > 0 ? "moving" : ""}`} style={{ "--move-progress": `${progress}%` } as React.CSSProperties}>
          <span className="move-ring" aria-hidden="true" />
          <span className="move-princess" aria-hidden="true">👸</span>
          <span className="move-pose" aria-hidden="true">{challenge.poseEmoji}</span>
          <span className="move-theme" aria-hidden="true">{challenge.emoji}</span>
          {seconds !== null && <span className="move-count" aria-live="polite">{seconds > 0 ? seconds : "★"}</span>}
        </div>
        <h1 id="game-title">{challenge.title}</h1>
        <p className="move-action">{challenge.action}</p>
        <div className="move-cues" aria-label="Make space, copy the move, and keep moving until the star">
          <span><b aria-hidden="true">↔</b><small>Make space</small></span>
          <span><b aria-hidden="true">👸</b><small>Copy the move</small></span>
          <span><b aria-hidden="true">★</b><small>Reach the star</small></span>
        </div>
        {seconds === null && !starting && listening && fallbackReady ? (
          <button className="move-button" type="button" onClick={() => onStart(challenge)} disabled={disabled}><span aria-hidden="true">✨</span><span>Let&apos;s move!</span></button>
        ) : seconds === null && !starting && listening ? (
          <div className="movement-message movement-watching" aria-label="The princess is watching for the royal move"><span aria-hidden="true">👸 👀 ⭐</span></div>
        ) : seconds === null || starting ? (
          <div className="movement-message movement-listen" aria-label="Listen to the princess, then begin"><span aria-hidden="true">👸 🔊 ✨</span></div>
        ) : (
          <div className="movement-message" aria-live="polite">{seconds > 0 ? "Keep going!" : "Beautiful!"}</div>
        )}
      </div>
    </div>
  );
}
