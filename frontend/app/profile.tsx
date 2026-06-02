import React, { useEffect, useState, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Alert,
  Switch,
  Image,
  Modal,
  Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, Stack } from 'expo-router';
import { useAuth, authHeaders } from '../src/utils/AuthContext';
import { AVATAR_PRESETS, getAvatarPreset } from '../src/utils/avatars';
import {
  loadReminderSettings,
  saveReminderSettings,
  scheduleReminders,
  requestNotificationPermission,
  cancelAllReminders,
  DAY_LABELS,
  ReminderSettings,
  DEFAULT_REMINDER,
} from '../src/utils/notifications';

const API_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';

const SUBJECT_OPTIONS = [
  'Matematica', 'Italiano', 'Storia', 'Geografia', 'Inglese',
  'Francese', 'Spagnolo', 'Latino', 'Greco', 'Filosofia',
  'Fisica', 'Chimica', 'Biologia', 'Scienze', 'Arte',
  'Musica', 'Informatica', 'Educazione fisica', 'Economia', 'Diritto',
];

export default function ProfileScreen() {
  const router = useRouter();
  const { user, token, updateUser, signOut } = useAuth();

  const [name, setName] = useState(user?.name || '');
  const [school, setSchool] = useState(user?.school || '');
  const [classYear, setClassYear] = useState(user?.class_year || '');
  const [age, setAge] = useState(user?.age ? String(user.age) : '');
  const [city, setCity] = useState(user?.city || '');
  const [studyGoals, setStudyGoals] = useState(user?.study_goals || '');
  const [favoriteSubjects, setFavoriteSubjects] = useState<string[]>(user?.favorite_subjects || []);
  const [avatarId, setAvatarId] = useState<string | null>(user?.avatar_id || null);
  const [saving, setSaving] = useState(false);
  const [showAvatarModal, setShowAvatarModal] = useState(false);

  const [reminders, setReminders] = useState<ReminderSettings>(DEFAULT_REMINDER);
  const [savingReminders, setSavingReminders] = useState(false);
  const [showTimePicker, setShowTimePicker] = useState(false);

  useEffect(() => {
    loadReminderSettings().then(setReminders).catch(() => {});
  }, []);

  const toggleSubject = (s: string) => {
    setFavoriteSubjects(prev => prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]);
  };

  const toggleDay = (d: number) => {
    setReminders(prev => ({
      ...prev,
      days: prev.days.includes(d) ? prev.days.filter(x => x !== d) : [...prev.days, d].sort(),
    }));
  };

  const saveProfile = useCallback(async () => {
    if (!token) return;
    setSaving(true);
    try {
      const body: any = {
        name: name.trim(),
        school: school.trim(),
        class_year: classYear.trim(),
        city: city.trim(),
        study_goals: studyGoals.trim(),
        favorite_subjects: favoriteSubjects,
        avatar_id: avatarId,
      };
      if (age.trim()) {
        const n = parseInt(age, 10);
        if (!isNaN(n)) body.age = n;
      }
      const resp = await fetch(`${API_URL}/api/auth/profile`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify(body),
      });
      if (!resp.ok) {
        const e = await resp.json().catch(() => ({}));
        throw new Error(e.detail || 'Errore nel salvataggio');
      }
      const data = await resp.json();
      if (data.user) updateUser(data.user);
      if (Platform.OS === 'web') {
        // No-op alert; mostra toast inline
      }
      Alert.alert('Profilo salvato', 'Le tue informazioni sono state aggiornate.');
    } catch (e: any) {
      Alert.alert('Errore', e?.message || 'Impossibile salvare il profilo');
    } finally {
      setSaving(false);
    }
  }, [token, name, school, classYear, city, studyGoals, favoriteSubjects, avatarId, age, updateUser]);

  const toggleReminders = useCallback(async (value: boolean) => {
    const next = { ...reminders, enabled: value };
    setReminders(next);
    if (value) {
      const perm = await requestNotificationPermission();
      if (!perm.granted) {
        setReminders({ ...next, enabled: false });
        if (Platform.OS === 'web') {
          Alert.alert('Permesso necessario', "Le notifiche del browser non sono autorizzate. Abilitale dalle impostazioni del browser.");
        } else {
          Alert.alert(
            'Permesso necessario',
            'Per ricevere i promemoria di studio devi autorizzare le notifiche.',
            perm.canAskAgain
              ? [{ text: 'OK' }]
              : [
                  { text: 'Annulla', style: 'cancel' },
                  { text: 'Apri impostazioni', onPress: () => Linking.openSettings() },
                ]
          );
        }
        return;
      }
    }
    await saveReminderSettings(next);
    if (value) {
      const res = await scheduleReminders(next);
      if (Platform.OS !== 'web' && res.scheduled === 0) {
        Alert.alert('Attenzione', 'Nessun giorno selezionato per i promemoria.');
      }
    } else {
      await cancelAllReminders();
    }
  }, [reminders]);

  const saveAllReminders = useCallback(async () => {
    setSavingReminders(true);
    try {
      await saveReminderSettings(reminders);
      if (reminders.enabled) {
        const res = await scheduleReminders(reminders);
        Alert.alert(
          'Promemoria salvati',
          Platform.OS === 'web'
            ? "Su web le notifiche programmate non funzionano in background. Funzioneranno su iPhone/Android dopo l'installazione dell'app."
            : `${res.scheduled} promemoria settimanali programmati 🔔`
        );
      } else {
        await cancelAllReminders();
        Alert.alert('Promemoria disattivati', 'Non riceverai più notifiche.');
      }
    } finally {
      setSavingReminders(false);
    }
  }, [reminders]);

  const currentAvatar = getAvatarPreset(avatarId);

  return (
    <SafeAreaView style={styles.container} edges={['bottom']}>
      <Stack.Screen options={{ headerShown: false }} />
      {/* Header personalizzato */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Ionicons name="chevron-back" size={28} color="#FFFFFF" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Il tuo profilo</Text>
        <View style={{ width: 28 }} />
      </View>

      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          {/* AVATAR */}
          <View style={styles.avatarSection}>
            <TouchableOpacity style={styles.avatarBig} onPress={() => setShowAvatarModal(true)}>
              {currentAvatar ? (
                <View style={[styles.avatarBig, { backgroundColor: currentAvatar.bg }]}>
                  <Ionicons name={currentAvatar.icon} size={48} color="#FFFFFF" />
                </View>
              ) : user?.picture ? (
                <Image source={{ uri: user.picture }} style={styles.avatarBig} />
              ) : (
                <Text style={styles.avatarBigText}>{(user?.name || 'U').slice(0, 1).toUpperCase()}</Text>
              )}
              <View style={styles.avatarEditBadge}>
                <Ionicons name="pencil" size={14} color="#FFFFFF" />
              </View>
            </TouchableOpacity>
            <Text style={styles.userName}>{user?.name || 'Utente'}</Text>
            <Text style={styles.userEmail}>{user?.email}</Text>
            <TouchableOpacity onPress={() => setShowAvatarModal(true)}>
              <Text style={styles.changeAvatarText}>Cambia avatar</Text>
            </TouchableOpacity>
          </View>

          {/* DATI PERSONALI */}
          <Text style={styles.sectionTitle}>📋 Dati personali</Text>
          <View style={styles.card}>
            <Text style={styles.fieldLabel}>Nome</Text>
            <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Il tuo nome" placeholderTextColor="#6B7280" />

            <View style={styles.row}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>Età</Text>
                <TextInput style={styles.input} value={age} onChangeText={setAge} placeholder="es. 16" placeholderTextColor="#6B7280" keyboardType="number-pad" />
              </View>
              <View style={{ flex: 2, marginLeft: 12 }}>
                <Text style={styles.fieldLabel}>Città</Text>
                <TextInput style={styles.input} value={city} onChangeText={setCity} placeholder="es. Milano" placeholderTextColor="#6B7280" />
              </View>
            </View>
          </View>

          {/* SCUOLA */}
          <Text style={styles.sectionTitle}>🏫 Scuola</Text>
          <View style={styles.card}>
            <Text style={styles.fieldLabel}>Nome scuola</Text>
            <TextInput style={styles.input} value={school} onChangeText={setSchool} placeholder="es. Liceo Galilei" placeholderTextColor="#6B7280" />

            <Text style={styles.fieldLabel}>Classe attuale</Text>
            <TextInput style={styles.input} value={classYear} onChangeText={setClassYear} placeholder="es. 3° Liceo Scientifico" placeholderTextColor="#6B7280" />
          </View>

          {/* MATERIE PREFERITE */}
          <Text style={styles.sectionTitle}>📚 Materie preferite</Text>
          <View style={styles.card}>
            <Text style={styles.helperText}>Aiutano il tutor a personalizzare quiz e spiegazioni.</Text>
            <View style={styles.chipContainer}>
              {SUBJECT_OPTIONS.map(s => {
                const active = favoriteSubjects.includes(s);
                return (
                  <TouchableOpacity key={s} style={[styles.chip, active && styles.chipActive]} onPress={() => toggleSubject(s)}>
                    <Text style={[styles.chipText, active && styles.chipTextActive]}>{s}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          {/* OBIETTIVI */}
          <Text style={styles.sectionTitle}>🎯 Obiettivi di studio</Text>
          <View style={styles.card}>
            <Text style={styles.helperText}>Cosa vorresti raggiungere? (es. "Migliorare in matematica", "Studiare 1h al giorno")</Text>
            <TextInput
              style={[styles.input, styles.textArea]}
              value={studyGoals}
              onChangeText={setStudyGoals}
              placeholder="Scrivi i tuoi obiettivi..."
              placeholderTextColor="#6B7280"
              multiline
              maxLength={500}
            />
          </View>

          {/* SAVE BUTTON */}
          <TouchableOpacity style={styles.saveButton} onPress={saveProfile} disabled={saving}>
            {saving ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveButtonText}>Salva profilo</Text>}
          </TouchableOpacity>

          {/* NOTIFICHE */}
          <Text style={styles.sectionTitle}>🔔 Promemoria di studio</Text>
          <View style={styles.card}>
            <View style={styles.switchRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.switchLabel}>Attiva promemoria</Text>
                <Text style={styles.helperText}>
                  {Platform.OS === 'web'
                    ? 'Su web i promemoria non funzionano in background. Disponibile su iPhone/Android.'
                    : 'Ricevi una notifica ogni giorno per ricordarti di studiare.'}
                </Text>
              </View>
              <Switch
                value={reminders.enabled}
                onValueChange={toggleReminders}
                trackColor={{ false: '#374151', true: '#6366F1' }}
                thumbColor="#FFFFFF"
              />
            </View>

            <View style={styles.divider} />

            <Text style={styles.fieldLabel}>Orario</Text>
            <TouchableOpacity style={styles.timeButton} onPress={() => setShowTimePicker(true)}>
              <Ionicons name="time-outline" size={20} color="#A5B4FC" />
              <Text style={styles.timeText}>
                {String(reminders.hour).padStart(2, '0')}:{String(reminders.minute).padStart(2, '0')}
              </Text>
            </TouchableOpacity>

            <Text style={styles.fieldLabel}>Giorni della settimana</Text>
            <View style={styles.daysRow}>
              {DAY_LABELS.map((lbl, idx) => {
                const active = reminders.days.includes(idx);
                return (
                  <TouchableOpacity key={lbl} style={[styles.dayChip, active && styles.dayChipActive]} onPress={() => toggleDay(idx)}>
                    <Text style={[styles.dayChipText, active && styles.dayChipTextActive]}>{lbl}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.fieldLabel}>Messaggio</Text>
            <TextInput
              style={styles.input}
              value={reminders.message}
              onChangeText={t => setReminders(prev => ({ ...prev, message: t }))}
              placeholder="Es. È ora di studiare! 📚"
              placeholderTextColor="#6B7280"
              maxLength={120}
            />

            <TouchableOpacity style={[styles.saveButton, styles.saveSecondary]} onPress={saveAllReminders} disabled={savingReminders}>
              {savingReminders ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.saveButtonText}>Salva promemoria</Text>}
            </TouchableOpacity>
          </View>

          {/* LOGOUT */}
          <TouchableOpacity
            style={styles.logoutButton}
            onPress={() => {
              if (Platform.OS === 'web') {
                if (window.confirm('Vuoi disconnetterti?')) signOut();
              } else {
                Alert.alert('Esci', 'Vuoi disconnetterti?', [
                  { text: 'Annulla', style: 'cancel' },
                  { text: 'Esci', style: 'destructive', onPress: () => signOut() },
                ]);
              }
            }}
          >
            <Ionicons name="log-out-outline" size={20} color="#EF4444" />
            <Text style={styles.logoutText}>Esci dal tuo account</Text>
          </TouchableOpacity>

          <View style={{ height: 40 }} />
        </ScrollView>
      </KeyboardAvoidingView>

      {/* AVATAR MODAL */}
      <Modal visible={showAvatarModal} animationType="slide" transparent onRequestClose={() => setShowAvatarModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Scegli il tuo avatar</Text>
              <TouchableOpacity onPress={() => setShowAvatarModal(false)}>
                <Ionicons name="close" size={28} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <View style={styles.avatarGrid}>
              {AVATAR_PRESETS.map(a => {
                const active = avatarId === a.id;
                return (
                  <TouchableOpacity
                    key={a.id}
                    style={[styles.avatarOption, { backgroundColor: a.bg }, active && styles.avatarOptionActive]}
                    onPress={() => { setAvatarId(a.id); setShowAvatarModal(false); }}
                  >
                    <Ionicons name={a.icon} size={36} color="#FFFFFF" />
                    {active && (
                      <View style={styles.avatarCheckBadge}>
                        <Ionicons name="checkmark" size={14} color="#FFFFFF" />
                      </View>
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
            <TouchableOpacity
              style={[styles.saveButton, styles.saveSecondary, { marginTop: 16 }]}
              onPress={() => { setAvatarId(null); setShowAvatarModal(false); }}
            >
              <Text style={styles.saveButtonText}>Nessun avatar (iniziale)</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* TIME PICKER MODAL (semplice, custom) */}
      <Modal visible={showTimePicker} animationType="slide" transparent onRequestClose={() => setShowTimePicker(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Orario promemoria</Text>
              <TouchableOpacity onPress={() => setShowTimePicker(false)}>
                <Ionicons name="close" size={28} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
            <View style={styles.timePickerRow}>
              <View style={styles.timePickerColumn}>
                <Text style={styles.timePickerLabel}>Ora</Text>
                <ScrollView style={styles.timePickerScroll}>
                  {Array.from({ length: 24 }).map((_, h) => (
                    <TouchableOpacity
                      key={h}
                      style={[styles.timePickerItem, reminders.hour === h && styles.timePickerItemActive]}
                      onPress={() => setReminders(prev => ({ ...prev, hour: h }))}
                    >
                      <Text style={[styles.timePickerText, reminders.hour === h && styles.timePickerTextActive]}>
                        {String(h).padStart(2, '0')}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
              <View style={styles.timePickerColumn}>
                <Text style={styles.timePickerLabel}>Minuti</Text>
                <ScrollView style={styles.timePickerScroll}>
                  {[0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55].map(m => (
                    <TouchableOpacity
                      key={m}
                      style={[styles.timePickerItem, reminders.minute === m && styles.timePickerItemActive]}
                      onPress={() => setReminders(prev => ({ ...prev, minute: m }))}
                    >
                      <Text style={[styles.timePickerText, reminders.minute === m && styles.timePickerTextActive]}>
                        {String(m).padStart(2, '0')}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            </View>
            <TouchableOpacity style={[styles.saveButton, { marginTop: 12 }]} onPress={() => setShowTimePicker(false)}>
              <Text style={styles.saveButtonText}>Conferma</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F172A' },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingVertical: 14,
    borderBottomWidth: 1, borderBottomColor: '#1F2937',
  },
  headerTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  scroll: { padding: 20, paddingBottom: 40 },

  avatarSection: { alignItems: 'center', marginBottom: 24 },
  avatarBig: { width: 110, height: 110, borderRadius: 55, justifyContent: 'center', alignItems: 'center', backgroundColor: '#6366F1', overflow: 'hidden' },
  avatarBigText: { color: '#FFFFFF', fontSize: 40, fontWeight: '700' },
  avatarEditBadge: {
    position: 'absolute', right: 0, bottom: 0,
    width: 32, height: 32, borderRadius: 16,
    backgroundColor: '#10B981', justifyContent: 'center', alignItems: 'center',
    borderWidth: 3, borderColor: '#0F172A',
  },
  userName: { color: '#FFFFFF', fontSize: 22, fontWeight: '700', marginTop: 12 },
  userEmail: { color: '#9CA3AF', fontSize: 13, marginTop: 4 },
  changeAvatarText: { color: '#A5B4FC', fontSize: 13, fontWeight: '600', marginTop: 8 },

  sectionTitle: { color: '#A5B4FC', fontSize: 13, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, marginTop: 18, marginBottom: 8 },
  card: { backgroundColor: '#1F2937', borderRadius: 14, padding: 14, gap: 10 },
  fieldLabel: { color: '#9CA3AF', fontSize: 12, fontWeight: '600', marginTop: 4 },
  helperText: { color: '#6B7280', fontSize: 12, lineHeight: 16 },
  input: {
    backgroundColor: '#0F172A', borderWidth: 1, borderColor: '#374151',
    borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10,
    color: '#FFFFFF', fontSize: 14,
  },
  textArea: { minHeight: 80, textAlignVertical: 'top' },
  row: { flexDirection: 'row', alignItems: 'flex-start' },

  chipContainer: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: '#0F172A', borderWidth: 1, borderColor: '#374151' },
  chipActive: { backgroundColor: '#6366F1', borderColor: '#6366F1' },
  chipText: { color: '#9CA3AF', fontSize: 12, fontWeight: '600' },
  chipTextActive: { color: '#FFFFFF' },

  saveButton: {
    marginTop: 16, backgroundColor: '#6366F1',
    paddingVertical: 14, borderRadius: 12, alignItems: 'center', justifyContent: 'center',
  },
  saveSecondary: { backgroundColor: '#10B981' },
  saveButtonText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },

  switchRow: { flexDirection: 'row', alignItems: 'center' },
  switchLabel: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  divider: { height: 1, backgroundColor: '#374151', marginVertical: 8 },

  timeButton: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#0F172A', padding: 12, borderRadius: 10, borderWidth: 1, borderColor: '#374151' },
  timeText: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },

  daysRow: { flexDirection: 'row', gap: 6, marginTop: 4 },
  dayChip: { flex: 1, paddingVertical: 10, borderRadius: 10, backgroundColor: '#0F172A', borderWidth: 1, borderColor: '#374151', alignItems: 'center' },
  dayChipActive: { backgroundColor: '#6366F1', borderColor: '#6366F1' },
  dayChipText: { color: '#9CA3AF', fontSize: 12, fontWeight: '700' },
  dayChipTextActive: { color: '#FFFFFF' },

  logoutButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10,
    marginTop: 24, padding: 14, borderRadius: 12,
    backgroundColor: '#1F2937', borderWidth: 1, borderColor: '#7F1D1D',
  },
  logoutText: { color: '#EF4444', fontWeight: '700', fontSize: 14 },

  // Modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.7)', justifyContent: 'flex-end' },
  modalContent: { backgroundColor: '#1F2937', borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 20, paddingBottom: 32 },
  modalHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 },
  modalTitle: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
  avatarGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between' },
  avatarOption: {
    width: '22%', aspectRatio: 1, borderRadius: 50,
    justifyContent: 'center', alignItems: 'center',
    borderWidth: 3, borderColor: 'transparent', position: 'relative',
  },
  avatarOptionActive: { borderColor: '#FFFFFF' },
  avatarCheckBadge: {
    position: 'absolute', top: -4, right: -4,
    width: 24, height: 24, borderRadius: 12,
    backgroundColor: '#10B981', justifyContent: 'center', alignItems: 'center',
    borderWidth: 2, borderColor: '#1F2937',
  },

  timePickerRow: { flexDirection: 'row', gap: 12 },
  timePickerColumn: { flex: 1 },
  timePickerLabel: { color: '#9CA3AF', fontSize: 12, fontWeight: '600', marginBottom: 6, textAlign: 'center' },
  timePickerScroll: { maxHeight: 220, backgroundColor: '#0F172A', borderRadius: 10 },
  timePickerItem: { paddingVertical: 12, alignItems: 'center' },
  timePickerItemActive: { backgroundColor: '#6366F1' },
  timePickerText: { color: '#9CA3AF', fontSize: 16, fontWeight: '600' },
  timePickerTextActive: { color: '#FFFFFF', fontSize: 18, fontWeight: '700' },
});
