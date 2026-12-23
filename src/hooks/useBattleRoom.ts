import {useCallback, useEffect, useRef, useState} from 'react';
import {AppState} from 'react-native';
import {useConvexAuth, useMutation, useQuery} from 'convex/react';
import {api} from '../../convex/_generated/api';
import {BATTLE_HEARTBEAT_MS} from '../../convex/battle/logic';
import {getLocale} from '../STRINGS';
import {estimateClockOffset} from '../utils/battle';
import {logError} from '../utils/error';

// A reply slower than this says little about the server clock.
const MAX_CLOCK_ROUND_TRIP_MS = 2000;

type QuizLanguage = 'en' | 'ko' | 'ja';

export type BattleJoinError =
  | 'not_authenticated'
  | 'no_profile'
  | 'invalid_code'
  | 'not_found'
  | 'closed'
  | 'finished'
  | 'started'
  | 'full'
  | 'host_offline'
  | 'insufficient_bulbs'
  | 'kicked'
  | 'network';

function quizLanguage(): QuizLanguage {
  const locale = getLocale();
  return locale === 'ko' || locale === 'ja' ? locale : 'en';
}

/**
 * Subscribes to a battle room, takes the seat, keeps it with heartbeats and
 * keeps an estimate of the server clock for the countdowns.
 */
export function useBattleRoom(code: string) {
  const {isAuthenticated, isLoading: isAuthLoading} = useConvexAuth();
  const room = useQuery(api.battle.queries.getRoom, {
    code,
    language: quizLanguage(),
  });
  const joinRoom = useMutation(api.battle.mutations.joinRoom);
  const heartbeat = useMutation(api.battle.mutations.heartbeat);
  const leaveRoom = useMutation(api.battle.mutations.leave);

  const [offsetMs, setOffsetMs] = useState(0);
  const [joinError, setJoinError] = useState<BattleJoinError | null>(null);
  const [joinedCode, setJoinedCode] = useState<string | null>(null);
  const hasJoined = joinedCode === code;
  const joinedKeyRef = useRef<string | null>(null);

  const hasClockRef = useRef(false);
  const [joinAttempt, setJoinAttempt] = useState(0);

  const syncClock = useCallback((sentAt: number, serverNow: number) => {
    const receivedAt = Date.now();
    if (hasClockRef.current && receivedAt - sentAt > MAX_CLOCK_ROUND_TRIP_MS) {
      return;
    }
    hasClockRef.current = true;
    setOffsetMs(estimateClockOffset(sentAt, receivedAt, serverNow));
  }, []);

  useEffect(() => {
    if (isAuthLoading || !isAuthenticated || !code) return;
    if (joinedKeyRef.current === code) return;
    joinedKeyRef.current = code;
    const sentAt = Date.now();
    joinRoom({code})
      .then((result) => {
        if (result.ok) {
          syncClock(sentAt, result.serverNow);
          setJoinedCode(code);
          setJoinError(null);
        } else {
          setJoinError(result.reason);
        }
      })
      .catch((error: unknown) => {
        logError(error, 'battle-join');
        joinedKeyRef.current = null;
        setJoinError('network');
      });
  }, [code, isAuthLoading, isAuthenticated, joinAttempt, joinRoom, syncClock]);

  // A host who was away or a dropped connection can come back, so ask again
  // when the host shows up or the player returns to the app.
  const hostSeenAt = room?.host?.seenAt;
  const refusedHostSeenAtRef = useRef(hostSeenAt);
  useEffect(() => {
    if (joinError !== 'host_offline' && joinError !== 'network') {
      refusedHostSeenAtRef.current = hostSeenAt;
      return;
    }
    const retry = () => {
      joinedKeyRef.current = null;
      setJoinAttempt((attempt) => attempt + 1);
    };
    if (hostSeenAt !== refusedHostSeenAtRef.current) {
      refusedHostSeenAtRef.current = hostSeenAt;
      retry();
    }
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') retry();
    });
    return () => subscription.remove();
  }, [hostSeenAt, joinError]);

  const isLive =
    hasJoined &&
    room?.myRole !== null &&
    (room?.status === 'waiting' || room?.status === 'playing');

  useEffect(() => {
    if (!isLive) return;
    const beat = () => {
      const sentAt = Date.now();
      heartbeat({code})
        .then((result) => syncClock(sentAt, result.serverNow))
        .catch((error: unknown) => logError(error, 'battle-heartbeat'));
    };
    // Beat right away and on every return to the app: a host who stepped out
    // to share the link would otherwise read as offline for up to a beat.
    beat();
    const interval = setInterval(beat, BATTLE_HEARTBEAT_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') beat();
    });
    return () => {
      clearInterval(interval);
      subscription.remove();
    };
  }, [code, heartbeat, isLive, syncClock]);

  const leave = useCallback(async () => {
    try {
      await leaveRoom({code});
    } catch (error) {
      logError(error, 'battle-leave');
    }
  }, [code, leaveRoom]);

  return {
    room,
    joinError,
    hasJoined,
    offsetMs,
    isAuthenticated,
    isAuthLoading,
    leave,
  };
}
