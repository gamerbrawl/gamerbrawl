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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';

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
};

export default function StudyTimer() {
  const [isStudying, setIsStudying] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [points, setPoints] = useState(0);
  const [totalStudyTime, setTotalStudyTime] = useState(0);
  const [blockedApps, setBlockedApps] = useState<string[]>([]);
  const [showAppSelector, setShowAppSelector] = useState(false);
  const [lastPointsAwarded, setLastPointsAwarded] = useState(0);
  
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Load saved data on mount
  useEffect(() => {
    loadSavedData();
  }, []);

  // Timer effect
  useEffect(() => {
    if (isStudying) {
      timerRef.current = setInterval(() => {
        setSeconds(prev => prev + 1);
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
      const [savedPoints, savedApps, savedTime] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEYS.POINTS),
        AsyncStorage.getItem(STORAGE_KEYS.BLOCKED_APPS),
        AsyncStorage.getItem(STORAGE_KEYS.TOTAL_STUDY_TIME),
      ]);

      if (savedPoints) setPoints(parseInt(savedPoints, 10));
      if (savedApps) setBlockedApps(JSON.parse(savedApps));
      if (savedTime) setTotalStudyTime(parseInt(savedTime, 10));
    } catch (error) {
      console.error('Error loading saved data:', error);
    }
  };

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
  };

  const stopStudying = () => {
    setIsStudying(false);
    const newTotalTime = totalStudyTime + seconds;
    setTotalStudyTime(newTotalTime);
    saveTotalStudyTime(newTotalTime);
    
    const minutesStudied = Math.floor(seconds / 60);
    Alert.alert(
      'Sessione completata!',
      `Hai studiato per ${formatTime(seconds)}.\nContinua così!`,
      [{ text: 'OK' }]
    );
    setSeconds(0);
    setLastPointsAwarded(0);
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
          <Text style={styles.title}>StudyFocus</Text>
          <Text style={styles.subtitle}>Concentrati sullo studio</Text>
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
                Prossimi 10 punti tra {formatTime(3600 - (seconds % 3600))}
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
  },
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
