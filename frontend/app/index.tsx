import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Modal,
  Alert,
  Platform,
  AppState,
  AppStateStatus,
  Image,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useRouter } from 'expo-router';
import { useAuth } from '../src/utils/AuthContext';
import { getAvatarPreset } from '../src/utils/avatars';

// Predefined apps to block (simulated)
const AVAILABLE_APPS = [
  { id: '1', name: 'Instagram', icon: 'logo-instagram' },
  { id: '2', name: 'TikTok', icon: 'musical-notes' },
  { id: '3', name: 'YouTube', icon: 'logo-youtube' },
  { id: '4', name: 'Facebook', icon: 'logo-facebook' },
  { id: '5', name: 'Twitter/X', icon: 'logo-twitter' },
  { id: '6', name: 'WhatsApp', icon: 'logo-whatsapp' },
  { id: '7', name: 'Snapchat', icon: 'camera' },
  { id: '8', name: 'Netflix', icon: 'film' },
  { id: '9', name: 'Giochi', icon: 'game-controller' },
  { id: '10', name: 'Reddit', icon: 'logo-reddit' },
];

const STORAGE_KEYS = {
  POINTS: 'study_points',
  BLOCKED_APPS: 'blocked_apps',
  TOTAL_STUDY_TIME: 'total_study_time',
  SCREEN_TIME_TODAY: 'screen_time_today',
  SCREEN_TIME_DATE: 'screen_time_date',
  LAST_SESSION_MIN: 'last_session_minutes',
  CURRENT_SESSION: 'current_session_seconds',
  IS_STUDYING: 'is_studying',
};

const API_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';

export default function StudyTimer() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const [isStudying, setIsStudying] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [points, setPoints] = useState(0);
  const [totalStudyTime, setTotalStudyTime] = useState(0);
  const [blockedApps, setBlockedApps] = useState<string[]>([]);
  const [showAppSelector, setShowAppSelector] = useState(false);
  const [lastPointsAwarded, setLastPointsAwarded] = useState(0);
  const [screenTimeToday, setScreenTimeToday] = useState(0);
  const [coachTip, setCoachTip] = useState<string>('');
  const [loadingTip, setLoadingTip] = useState(false);

  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const screenTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastActiveAt = useRef<number>(Date.now());

  // Load saved data on mount
  useEffect(() => {
    loadSavedData();
    fetchCoachTip();
  }, []);

  // ------- SCREEN TIME TRACKING (tempo passato sull'app) -------
  useEffect(() => {
    const startScreenTracking = () => {
      lastActiveAt.current = Date.now();
      if (screenTimerRef.current) return;
      screenTimerRef.current = setInterval(() => {
        setScreenTimeToday(prev => {
          const next = prev + 1;
          AsyncStorage.setItem(STORAGE_KEYS.SCREEN_TIME_TODAY, next.toString()).catch(() => {});
          return next;
        });
      }, 1000);
    };

    const stopScreenTracking = () => {
      if (screenTimerRef.current) {
        clearInterval(screenTimerRef.current);
        screenTimerRef.current = null;
      }
    };

    startScreenTracking();

    const sub = AppState.addEventListener('change', (state: AppStateStatus) => {
      if (state === 'active') startScreenTracking();
      else stopScreenTracking();
    });

    return () => {
      stopScreenTracking();
      sub.remove();
    };
  }, []);

  // Timer effect
  useEffect(() => {
    if (isStudying) {
      timerRef.current = setInterval(() => {
        setSeconds(prev => {
          const next = prev + 1;
          AsyncStorage.setItem(STORAGE_KEYS.CURRENT_SESSION, next.toString()).catch(() => {});
          return next;
        });
      }, 1000);
    } else if (timerRef.current) {
      clearInterval(timerRef.current);
    }

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [isStudying]);

  // Check for points every 20 minutes (1200 seconds)
  useEffect(() => {
    const currentPeriods = Math.floor(seconds / 1200); // 20 minutes = 1200 seconds
    if (currentPeriods > lastPointsAwarded) {
      const newPoints = points + 10;
      setPoints(newPoints);
      setLastPointsAwarded(currentPeriods);
      savePoints(newPoints);
      Alert.alert(
        '🎉 Complimenti!',
        `Hai studiato 20 minuti! +10 punti!\nTotale: ${newPoints} punti`,
        [{ text: 'OK' }]
      );
    }
  }, [seconds, lastPointsAwarded, points]);

  const loadSavedData = async () => {
    try {
      const todayStr = new Date().toISOString().slice(0, 10);
      const [savedPoints, savedApps, savedTime, savedScreen, savedScreenDate] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEYS.POINTS),
        AsyncStorage.getItem(STORAGE_KEYS.BLOCKED_APPS),
        AsyncStorage.getItem(STORAGE_KEYS.TOTAL_STUDY_TIME),
        AsyncStorage.getItem(STORAGE_KEYS.SCREEN_TIME_TODAY),
        AsyncStorage.getItem(STORAGE_KEYS.SCREEN_TIME_DATE),
      ]);

      if (savedPoints) setPoints(parseInt(savedPoints, 10));
      if (savedApps) setBlockedApps(JSON.parse(savedApps));
      if (savedTime) setTotalStudyTime(parseInt(savedTime, 10));

      // Reset screen time se è cambiato il giorno
      if (savedScreenDate !== todayStr) {
        await AsyncStorage.setItem(STORAGE_KEYS.SCREEN_TIME_DATE, todayStr);
        await AsyncStorage.setItem(STORAGE_KEYS.SCREEN_TIME_TODAY, '0');
        setScreenTimeToday(0);
      } else if (savedScreen) {
        setScreenTimeToday(parseInt(savedScreen, 10));
      }
    } catch (error) {
      console.error('Error loading saved data:', error);
    }
  };

  // ------- TUTOR PROATTIVO -------
  const fetchCoachTip = useCallback(async () => {
    if (!API_URL) return;
    try {
      setLoadingTip(true);
      const todayStr = new Date().toISOString().slice(0, 10);
      const [pts, totalT, blockedRaw, screenT, screenDate, lastMin] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEYS.POINTS),
        AsyncStorage.getItem(STORAGE_KEYS.TOTAL_STUDY_TIME),
        AsyncStorage.getItem(STORAGE_KEYS.BLOCKED_APPS),
        AsyncStorage.getItem(STORAGE_KEYS.SCREEN_TIME_TODAY),
        AsyncStorage.getItem(STORAGE_KEYS.SCREEN_TIME_DATE),
        AsyncStorage.getItem(STORAGE_KEYS.LAST_SESSION_MIN),
      ]);

      const blockedIds: string[] = blockedRaw ? JSON.parse(blockedRaw) : [];
      const blockedNames = blockedIds.map(id => AVAILABLE_APPS.find(a => a.id === id)?.name || id);
      const screenSeconds = screenDate === todayStr && screenT ? parseInt(screenT, 10) : 0;

      const ctrl = new AbortController();
      const to = setTimeout(() => ctrl.abort(), 25000);
      const resp = await fetch(`${API_URL}/api/coach/proactive`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          total_points: pts ? parseInt(pts, 10) : 0,
          total_study_seconds: totalT ? parseInt(totalT, 10) : 0,
          current_session_seconds: 0,
          is_studying: false,
          blocked_apps: blockedNames,
          screen_time_today_seconds: screenSeconds,
          last_study_session_minutes: lastMin ? parseInt(lastMin, 10) : 0,
        }),
        signal: ctrl.signal,
      });
      clearTimeout(to);
      if (resp.ok) {
        const data = await resp.json();
        if (data.suggestion) setCoachTip(data.suggestion);
      }
    } catch (e) {
      console.log('Coach tip fetch failed:', e);
    } finally {
      setLoadingTip(false);
    }
  }, []);

  const savePoints = async (newPoints: number) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.POINTS, newPoints.toString());
    } catch (error) {
      console.error('Error saving points:', error);
    }
  };

  const saveBlockedApps = async (apps: string[]) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.BLOCKED_APPS, JSON.stringify(apps));
    } catch (error) {
      console.error('Error saving blocked apps:', error);
    }
  };

  const saveTotalStudyTime = async (time: number) => {
    try {
      await AsyncStorage.setItem(STORAGE_KEYS.TOTAL_STUDY_TIME, time.toString());
    } catch (error) {
      console.error('Error saving study time:', error);
    }
  };

  const formatTime = (totalSeconds: number): string => {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    return `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  };

  const startStudying = () => {
    if (blockedApps.length === 0) {
      Alert.alert(
        'Nessuna app bloccata',
        'Seleziona almeno un\'app da evitare per iniziare a studiare.',
        [{ text: 'OK' }]
      );
      return;
    }
    setIsStudying(true);
    setSeconds(0);
    setLastPointsAwarded(0);
    AsyncStorage.setItem(STORAGE_KEYS.IS_STUDYING, 'true').catch(() => {});
    AsyncStorage.setItem(STORAGE_KEYS.CURRENT_SESSION, '0').catch(() => {});
  };

  const stopStudying = () => {
    setIsStudying(false);
    const newTotalTime = totalStudyTime + seconds;
    const sessionMinutes = Math.floor(seconds / 60);
    setTotalStudyTime(newTotalTime);
    saveTotalStudyTime(newTotalTime);
    AsyncStorage.setItem(STORAGE_KEYS.IS_STUDYING, 'false').catch(() => {});
    AsyncStorage.setItem(STORAGE_KEYS.CURRENT_SESSION, '0').catch(() => {});
    AsyncStorage.setItem(STORAGE_KEYS.LAST_SESSION_MIN, sessionMinutes.toString()).catch(() => {});

    Alert.alert(
      'Sessione completata!',
      `Hai studiato per ${formatTime(seconds)}.\nContinua così!`,
      [{ text: 'OK' }]
    );
    setSeconds(0);
    setLastPointsAwarded(0);
    // Aggiorna il consiglio del tutor
    fetchCoachTip();
  };

  const toggleAppBlock = (appId: string) => {
    const newBlockedApps = blockedApps.includes(appId)
      ? blockedApps.filter(id => id !== appId)
      : [...blockedApps, appId];
    
    setBlockedApps(newBlockedApps);
    saveBlockedApps(newBlockedApps);
  };

  const getBlockedAppNames = (): string => {
    return AVAILABLE_APPS
      .filter(app => blockedApps.includes(app.id))
      .map(app => app.name)
      .join(', ') || 'Nessuna';
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        {/* Header */}
        <View style={styles.header}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>StudyFocus</Text>
            <Text style={styles.subtitle}>
              {user?.name ? `Ciao ${user.name.split(' ')[0]} 👋` : 'Concentrati sullo studio'}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.profileButton}
            onPress={() => router.push('/profile')}
          >
            {(() => {
              const preset = getAvatarPreset(user?.avatar_id);
              if (preset) {
                return (
                  <View style={[styles.profileButton, { backgroundColor: preset.bg }]}>
                    <Ionicons name={preset.icon} size={22} color="#FFFFFF" />
                  </View>
                );
              }
              if (user?.picture) {
                return <Image source={{ uri: user.picture }} style={styles.profileImage} />;
              }
              return (
                <Text style={styles.profileInitial}>
                  {(user?.name || user?.email || 'U').slice(0, 1).toUpperCase()}
                </Text>
              );
            })()}
          </TouchableOpacity>
        </View>

        {/* Points Display */}
        <View style={styles.pointsCard}>
          <Ionicons name="trophy" size={32} color="#FCD34D" />
          <View style={styles.pointsInfo}>
            <Text style={styles.pointsLabel}>Punti totali</Text>
            <Text style={styles.pointsValue}>{points}</Text>
          </View>
          <View style={styles.pointsInfo}>
            <Text style={styles.pointsLabel}>Tempo totale</Text>
            <Text style={styles.pointsValueSmall}>{formatTime(totalStudyTime)}</Text>
          </View>
        </View>

        {/* TUTOR VIRTUALE - Consiglio proattivo */}
        <View style={styles.tutorCard}>
          <View style={styles.tutorHeader}>
            <View style={styles.tutorAvatar}>
              <Ionicons name="school" size={20} color="#FFFFFF" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.tutorName}>Tutor Virtuale</Text>
              <Text style={styles.tutorSubtitle}>
                Tempo sull'app oggi: {formatTime(screenTimeToday)}
              </Text>
            </View>
            <TouchableOpacity onPress={fetchCoachTip} disabled={loadingTip} style={styles.refreshButton}>
              <Ionicons name="refresh" size={18} color={loadingTip ? '#6B7280' : '#A5B4FC'} />
            </TouchableOpacity>
          </View>
          <Text style={styles.tutorMessage}>
            {coachTip || (loadingTip ? 'Sto pensando a un consiglio per te...' : 'Ciao! Tocca aggiorna per un consiglio personalizzato.')}
          </Text>
          <View style={styles.tutorActions}>
            <TouchableOpacity
              style={styles.tutorActionButton}
              onPress={() => router.push('/assistant?prompt=quiz')}
            >
              <Ionicons name="help-circle-outline" size={16} color="#FFFFFF" />
              <Text style={styles.tutorActionText}>Quiz di ripasso</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.tutorActionButton, styles.tutorActionSecondary]}
              onPress={() => router.push('/assistant?prompt=pausa')}
            >
              <Ionicons name="leaf-outline" size={16} color="#FFFFFF" />
              <Text style={styles.tutorActionText}>Pausa attiva</Text>
            </TouchableOpacity>
          </View>
        </View>

        {/* Timer Display */}
        <View style={[styles.timerCard, isStudying && styles.timerCardActive]}>
          <Text style={styles.timerLabel}>
            {isStudying ? 'Stai studiando...' : 'Pronto per studiare?'}
          </Text>
          <Text style={styles.timerValue}>{formatTime(seconds)}</Text>
          
          {isStudying && (
            <View style={styles.progressInfo}>
              <Ionicons name="time-outline" size={16} color="#9CA3AF" />
              <Text style={styles.progressText}>
                Prossimi 10 punti tra {formatTime(1200 - (seconds % 1200))}
              </Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.timerButton, isStudying && styles.stopButton]}
            onPress={isStudying ? stopStudying : startStudying}
          >
            <Ionicons
              name={isStudying ? 'stop' : 'play'}
              size={28}
              color="#FFFFFF"
            />
            <Text style={styles.timerButtonText}>
              {isStudying ? 'Ferma' : 'Inizia a studiare'}
            </Text>
          </TouchableOpacity>
        </View>

        {/* Blocked Apps Section */}
        <View style={styles.blockedSection}>
          <View style={styles.blockedHeader}>
            <Text style={styles.blockedTitle}>App da evitare</Text>
            <TouchableOpacity
              style={styles.editButton}
              onPress={() => setShowAppSelector(true)}
              disabled={isStudying}
            >
              <Ionicons name="settings-outline" size={20} color={isStudying ? '#6B7280' : '#6366F1'} />
              <Text style={[styles.editButtonText, isStudying && styles.disabledText]}>
                Modifica
              </Text>
            </TouchableOpacity>
          </View>

          {blockedApps.length > 0 ? (
            <View style={styles.blockedAppsList}>
              {AVAILABLE_APPS.filter(app => blockedApps.includes(app.id)).map(app => (
                <View key={app.id} style={styles.blockedAppItem}>
                  <Ionicons name={app.icon as any} size={20} color="#EF4444" />
                  <Text style={styles.blockedAppName}>{app.name}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={styles.noAppsText}>
              Nessuna app selezionata. Tocca "Modifica" per selezionare le app da evitare.
            </Text>
          )}
        </View>

        {/* Tips Section */}
        {isStudying && (
          <View style={styles.tipsCard}>
            <Ionicons name="bulb-outline" size={24} color="#FCD34D" />
            <Text style={styles.tipsText}>
              Ricorda: evita {getBlockedAppNames()} durante lo studio!
            </Text>
          </View>
        )}
      </ScrollView>

      {/* App Selector Modal */}
      <Modal
        visible={showAppSelector}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowAppSelector(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Seleziona app da evitare</Text>
              <TouchableOpacity onPress={() => setShowAppSelector(false)}>
                <Ionicons name="close" size={28} color="#FFFFFF" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.appList}>
              {AVAILABLE_APPS.map(app => (
                <TouchableOpacity
                  key={app.id}
                  style={[
                    styles.appItem,
                    blockedApps.includes(app.id) && styles.appItemSelected,
                  ]}
                  onPress={() => toggleAppBlock(app.id)}
                >
                  <View style={styles.appItemLeft}>
                    <Ionicons
                      name={app.icon as any}
                      size={24}
                      color={blockedApps.includes(app.id) ? '#EF4444' : '#9CA3AF'}
                    />
                    <Text style={styles.appItemName}>{app.name}</Text>
                  </View>
                  <Ionicons
                    name={blockedApps.includes(app.id) ? 'checkmark-circle' : 'ellipse-outline'}
                    size={24}
                    color={blockedApps.includes(app.id) ? '#6366F1' : '#6B7280'}
                  />
                </TouchableOpacity>
              ))}
            </ScrollView>

            <TouchableOpacity
              style={styles.doneButton}
              onPress={() => setShowAppSelector(false)}
            >
              <Text style={styles.doneButtonText}>Fatto</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#111827',
  },
  scrollContent: {
    padding: 20,
  },
  header: {
    marginBottom: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  profileButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#6366F1',
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  profileImage: { width: 44, height: 44 },
  profileInitial: { color: '#FFFFFF', fontWeight: '700', fontSize: 18 },
  title: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  subtitle: {
    fontSize: 16,
    color: '#9CA3AF',
    marginTop: 4,
  },
  pointsCard: {
    backgroundColor: '#1F2937',
    borderRadius: 16,
    padding: 20,
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 20,
    gap: 16,
  },
  pointsInfo: {
    flex: 1,
  },
  pointsLabel: {
    fontSize: 12,
    color: '#9CA3AF',
    marginBottom: 4,
  },
  pointsValue: {
    fontSize: 28,
    fontWeight: 'bold',
    color: '#FCD34D',
  },
  pointsValueSmall: {
    fontSize: 18,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  tutorCard: {
    backgroundColor: '#1E1B4B',
    borderRadius: 16,
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderColor: '#4338CA',
  },
  tutorHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginBottom: 10,
  },
  tutorAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#6366F1',
    justifyContent: 'center',
    alignItems: 'center',
  },
  tutorName: {
    fontSize: 15,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  tutorSubtitle: {
    fontSize: 11,
    color: '#A5B4FC',
    marginTop: 2,
  },
  refreshButton: {
    width: 36,
    height: 36,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 18,
    backgroundColor: '#312E81',
  },
  tutorMessage: {
    color: '#E0E7FF',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  tutorActions: {
    flexDirection: 'row',
    gap: 8,
  },
  tutorActionButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: '#6366F1',
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 10,
  },
  tutorActionSecondary: {
    backgroundColor: '#059669',
  },
  tutorActionText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '600',
  },
  timerCard: {
    backgroundColor: '#1F2937',
    borderRadius: 20,
    padding: 32,
    alignItems: 'center',
    marginBottom: 20,
    borderWidth: 2,
    borderColor: '#374151',
  },
  timerCardActive: {
    borderColor: '#6366F1',
    backgroundColor: '#1E1B4B',
  },
  timerLabel: {
    fontSize: 16,
    color: '#9CA3AF',
    marginBottom: 8,
  },
  timerValue: {
    fontSize: 56,
    fontWeight: 'bold',
    color: '#FFFFFF',
    fontVariant: ['tabular-nums'],
  },
  progressInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 12,
    marginBottom: 8,
  },
  progressText: {
    fontSize: 14,
    color: '#9CA3AF',
  },
  timerButton: {
    backgroundColor: '#6366F1',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 32,
    paddingVertical: 16,
    borderRadius: 30,
    marginTop: 20,
  },
  stopButton: {
    backgroundColor: '#EF4444',
  },
  timerButtonText: {
    color: '#FFFFFF',
    fontSize: 18,
    fontWeight: '600',
  },
  blockedSection: {
    backgroundColor: '#1F2937',
    borderRadius: 16,
    padding: 20,
    marginBottom: 20,
  },
  blockedHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  blockedTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  editButtonText: {
    color: '#6366F1',
    fontSize: 14,
    fontWeight: '500',
  },
  disabledText: {
    color: '#6B7280',
  },
  blockedAppsList: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  blockedAppItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#374151',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
  },
  blockedAppName: {
    color: '#FFFFFF',
    fontSize: 14,
  },
  noAppsText: {
    color: '#9CA3AF',
    fontSize: 14,
    textAlign: 'center',
  },
  tipsCard: {
    backgroundColor: '#422006',
    borderRadius: 12,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  tipsText: {
    color: '#FCD34D',
    fontSize: 14,
    flex: 1,
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#1F2937',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '80%',
    paddingBottom: Platform.OS === 'ios' ? 40 : 20,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#374151',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#FFFFFF',
  },
  appList: {
    padding: 16,
  },
  appItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderRadius: 12,
    marginBottom: 8,
    backgroundColor: '#374151',
  },
  appItemSelected: {
    backgroundColor: '#4C1D95',
  },
  appItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  appItemName: {
    fontSize: 16,
    color: '#FFFFFF',
  },
  doneButton: {
    backgroundColor: '#6366F1',
    marginHorizontal: 20,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
  },
  doneButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontWeight: '600',
  },
});
