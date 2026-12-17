import AsyncStorage from '@react-native-async-storage/async-storage';
import { Accelerometer } from 'expo-sensors';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useRef, useState } from 'react';
import {
  AppState,
  Keyboard,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

const RECORDS_KEY = '@strength-of-arm/records';
const ACTIVE_PROFILE_KEY = '@strength-of-arm/active-profile';
const ATTEMPT_SECONDS = 3;
const GRAVITY_MS2 = 9.81;

type Profile = {
  name: string;
  recordMs2: number;
};

const rankedProfiles = (profiles: Profile[]) =>
  [...profiles].sort((a, b) => b.recordMs2 - a.recordMs2);

export default function App() {
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [activeName, setActiveName] = useState('');
  const [nameInput, setNameInput] = useState('');
  const [attemptPeak, setAttemptPeak] = useState<number | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(ATTEMPT_SECONDS);
  const [isRecording, setIsRecording] = useState(false);
  const [message, setMessage] = useState('Add a profile to begin.');
  const subscriptionRef = useRef<{ remove: () => void } | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const attemptPeakRef = useRef(0);

  const stopAttempt = () => {
    subscriptionRef.current?.remove();
    subscriptionRef.current = null;
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  useEffect(() => {
    let mounted = true;

    const loadData = async () => {
      try {
        const [storedProfiles, storedActiveName] = await Promise.all([
          AsyncStorage.getItem(RECORDS_KEY),
          AsyncStorage.getItem(ACTIVE_PROFILE_KEY),
        ]);

        if (!mounted) return;

        const parsedProfiles: Profile[] = storedProfiles
          ? JSON.parse(storedProfiles)
          : [];
        setProfiles(parsedProfiles);

        if (storedActiveName && parsedProfiles.some((profile) => profile.name === storedActiveName)) {
          setActiveName(storedActiveName);
          setNameInput(storedActiveName);
        }
      } catch {
        setMessage('Saved records could not be loaded.');
      }
    };

    loadData();

    const appStateSubscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') {
        stopAttempt();
        setIsRecording(false);
        setSecondsLeft(ATTEMPT_SECONDS);
      }
    });

    return () => {
      mounted = false;
      appStateSubscription.remove();
      stopAttempt();
    };
  }, []);

  const saveProfiles = async (nextProfiles: Profile[], nextActiveName?: string) => {
    setProfiles(nextProfiles);
    await AsyncStorage.setItem(RECORDS_KEY, JSON.stringify(nextProfiles));
    if (nextActiveName !== undefined) {
      setActiveName(nextActiveName);
      await AsyncStorage.setItem(ACTIVE_PROFILE_KEY, nextActiveName);
    }
  };

  const selectProfile = async () => {
    const normalizedName = nameInput.trim().replace(/\s+/g, ' ').slice(0, 24);
    if (!normalizedName) {
      setMessage('Enter a name before starting.');
      return;
    }

    Keyboard.dismiss();
    const existing = profiles.find(
      (profile) => profile.name.toLowerCase() === normalizedName.toLowerCase(),
    );

    if (existing) {
      await saveProfiles(profiles, existing.name);
      setNameInput(existing.name);
      setAttemptPeak(null);
      setMessage(`${existing.name} is ready.`);
      return;
    }

    const nextProfiles = [...profiles, { name: normalizedName, recordMs2: 0 }];
    await saveProfiles(nextProfiles, normalizedName);
    setNameInput(normalizedName);
    setAttemptPeak(null);
    setMessage(`${normalizedName} was added.`);
  };

  const finishAttempt = async (peakMs2: number) => {
    stopAttempt();
    setIsRecording(false);
    setAttemptPeak(peakMs2);

    const profile = profiles.find((item) => item.name === activeName);
    if (!profile) return;

    if (peakMs2 > profile.recordMs2) {
      const nextProfiles = profiles.map((item) =>
        item.name === activeName ? { ...item, recordMs2: peakMs2 } : item,
      );
      await saveProfiles(rankedProfiles(nextProfiles));
      setMessage(`New record for ${activeName}: ${peakMs2.toFixed(1)} m/s²`);
    } else {
      setMessage(`Attempt saved. Best remains ${profile.recordMs2.toFixed(1)} m/s².`);
    }
  };

  const startAttempt = async () => {
    if (!activeName || isRecording) return;

    const available = await Accelerometer.isAvailableAsync();
    if (!available) {
      setMessage('This device does not expose an accelerometer.');
      return;
    }

    Accelerometer.setUpdateInterval(50);
    attemptPeakRef.current = 0;
    setAttemptPeak(null);
    setSecondsLeft(ATTEMPT_SECONDS);
    setIsRecording(true);
    setMessage('Shake the phone!');

    subscriptionRef.current = Accelerometer.addListener(({ x, y, z }) => {
      const magnitude = Math.sqrt(x * x + y * y + z * z) * GRAVITY_MS2;
      if (magnitude > attemptPeakRef.current) {
        attemptPeakRef.current = magnitude;
      }
    });

    const startedAt = Date.now();
    timerRef.current = setInterval(() => {
      const elapsedSeconds = (Date.now() - startedAt) / 1000;
      const remaining = Math.max(0, ATTEMPT_SECONDS - elapsedSeconds);
      setSecondsLeft(Math.ceil(remaining));

      if (remaining <= 0) {
        void finishAttempt(attemptPeakRef.current);
      }
    }, 50);
  };

  const activeProfile = profiles.find((profile) => profile.name === activeName);
  const leaderboard = rankedProfiles(profiles);

  return (
    <View style={styles.screen}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <View style={styles.header}>
          <Text style={styles.eyebrow}>LOCAL CHALLENGE</Text>
          <Text style={styles.title}>Strength of Arm</Text>
        </View>

        <View style={styles.profilePanel}>
          <Text style={styles.sectionLabel}>COMPETITOR</Text>
          <View style={styles.profileRow}>
            <TextInput
              value={nameInput}
              onChangeText={setNameInput}
              onSubmitEditing={selectProfile}
              placeholder="Player name"
              placeholderTextColor="#8A9199"
              maxLength={24}
              style={styles.input}
              editable={!isRecording}
            />
            <Pressable
              onPress={selectProfile}
              disabled={isRecording}
              style={({ pressed }) => [styles.profileButton, pressed && styles.pressed]}
            >
              <Text style={styles.profileButtonText}>Set</Text>
            </Pressable>
          </View>
          <Text style={styles.status}>{message}</Text>
        </View>

        <View style={[styles.challenge, isRecording && styles.challengeActive]}>
          <View style={styles.challengeTopline}>
            <Text style={styles.challengeLabel}>3 SECOND CHALLENGE</Text>
            {isRecording && <Text style={styles.timer}>{secondsLeft}</Text>}
          </View>

          {attemptPeak !== null ? (
            <View style={styles.resultBlock}>
              <Text style={styles.resultValue}>{attemptPeak.toFixed(1)}</Text>
              <Text style={styles.resultUnit}>m/s²</Text>
            </View>
          ) : (
            <View style={styles.resultBlock}>
              <Text style={styles.resultValue}>--.-</Text>
              <Text style={styles.resultUnit}>m/s²</Text>
            </View>
          )}

          <Pressable
            onPress={startAttempt}
            disabled={!activeProfile || isRecording}
            style={({ pressed }) => [
              styles.shakeButton,
              (!activeProfile || isRecording) && styles.shakeButtonDisabled,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.shakeButtonText}>
              {isRecording ? 'SHAKING...' : 'START 3 SEC CHALLENGE'}
            </Text>
          </Pressable>

          {activeProfile && (
            <Text style={styles.personalBest}>
              Personal best: {activeProfile.recordMs2 > 0 ? activeProfile.recordMs2.toFixed(1) : '--.-'} m/s²
            </Text>
          )}
        </View>

        <View style={styles.leaderboard}>
          <View style={styles.leaderboardHeader}>
            <Text style={styles.sectionTitle}>Leaderboard</Text>
            <Text style={styles.localLabel}>THIS DEVICE</Text>
          </View>

          {leaderboard.length === 0 ? (
            <Text style={styles.emptyText}>No records yet.</Text>
          ) : (
            leaderboard.map((profile, index) => (
              <View
                key={profile.name}
                style={[styles.leaderboardRow, profile.name === activeName && styles.activeRow]}
              >
                <View style={[styles.rank, index === 0 && styles.rankFirst]}>
                  <Text style={styles.rankText}>{index + 1}</Text>
                </View>
                <Text style={styles.playerName} numberOfLines={1}>{profile.name}</Text>
                <View style={styles.score}>
                  <Text style={styles.scoreValue}>
                    {profile.recordMs2 > 0 ? profile.recordMs2.toFixed(1) : '--.-'}
                  </Text>
                  <Text style={styles.scoreUnit}>m/s²</Text>
                </View>
              </View>
            ))
          )}
        </View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#10171C' },
  content: { paddingHorizontal: 20, paddingTop: 54, paddingBottom: 32 },
  header: { marginBottom: 22 },
  eyebrow: { color: '#F3C969', fontSize: 11, fontWeight: '800', letterSpacing: 1.8 },
  title: { color: '#F7F4EC', fontSize: 34, lineHeight: 40, fontWeight: '900', marginTop: 4 },
  profilePanel: { backgroundColor: '#1A2328', borderRadius: 8, padding: 14, marginBottom: 12 },
  sectionLabel: { color: '#99A5AA', fontSize: 10, fontWeight: '800', letterSpacing: 1.2, marginBottom: 8 },
  profileRow: { flexDirection: 'row', gap: 8 },
  input: { flex: 1, height: 46, backgroundColor: '#F7F4EC', borderRadius: 6, paddingHorizontal: 12, color: '#10171C', fontSize: 16, fontWeight: '700' },
  profileButton: { width: 62, height: 46, backgroundColor: '#F3C969', borderRadius: 6, alignItems: 'center', justifyContent: 'center' },
  profileButtonText: { color: '#10171C', fontWeight: '900' },
  status: { color: '#BAC3C7', fontSize: 13, marginTop: 9 },
  challenge: { backgroundColor: '#F7F4EC', borderRadius: 8, padding: 16, alignItems: 'center' },
  challengeActive: { borderWidth: 2, borderColor: '#F3C969' },
  challengeTopline: { width: '100%', minHeight: 28, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  challengeLabel: { color: '#6D777C', fontSize: 10, fontWeight: '900', letterSpacing: 1.2 },
  timer: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#10171C', color: '#F3C969', fontSize: 20, fontWeight: '900', textAlign: 'center', lineHeight: 38 },
  resultBlock: { height: 94, alignItems: 'center', justifyContent: 'center' },
  resultValue: { color: '#10171C', fontSize: 58, lineHeight: 62, fontWeight: '900' },
  resultUnit: { color: '#6D777C', fontSize: 12, fontWeight: '800' },
  shakeButton: { width: '100%', height: 54, backgroundColor: '#1E6F67', borderRadius: 6, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  shakeButtonDisabled: { backgroundColor: '#C7CFD1' },
  shakeButtonText: { color: '#FFFFFF', fontSize: 13, fontWeight: '900', letterSpacing: 0.8 },
  personalBest: { color: '#5D686D', fontSize: 12, fontWeight: '700', marginTop: 10 },
  leaderboard: { marginTop: 22 },
  leaderboardHeader: { height: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: '#354147' },
  sectionTitle: { color: '#F7F4EC', fontSize: 20, fontWeight: '900' },
  localLabel: { color: '#99A5AA', fontSize: 9, fontWeight: '900', letterSpacing: 1.1 },
  emptyText: { color: '#99A5AA', textAlign: 'center', paddingVertical: 24 },
  leaderboardRow: { height: 58, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#263136' },
  activeRow: { backgroundColor: '#1A2328', marginHorizontal: -8, paddingHorizontal: 8, borderRadius: 6 },
  rank: { width: 32, height: 32, borderRadius: 16, backgroundColor: '#354147', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  rankFirst: { backgroundColor: '#F3C969' },
  rankText: { color: '#10171C', fontWeight: '900', fontSize: 12 },
  playerName: { flex: 1, color: '#F7F4EC', fontSize: 15, fontWeight: '800' },
  score: { alignItems: 'flex-end', marginLeft: 8 },
  scoreValue: { color: '#F7F4EC', fontSize: 17, fontWeight: '900' },
  scoreUnit: { color: '#99A5AA', fontSize: 9, fontWeight: '800' },
  pressed: { opacity: 0.82 },
});
