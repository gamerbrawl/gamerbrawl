import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as WebBrowser from 'expo-web-browser';
import * as Linking from 'expo-linking';
import * as AppleAuthentication from 'expo-apple-authentication';
import { useAuth } from '../src/utils/AuthContext';

const API_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';

type Mode = 'choose' | 'email-login' | 'email-signup';

export default function LoginScreen() {
  const { signIn } = useAuth();
  const [mode, setMode] = useState<Mode>('choose');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [appleAvailable, setAppleAvailable] = useState<boolean | null>(null);

  // Check Apple availability
  React.useEffect(() => {
    if (Platform.OS === 'ios') {
      AppleAuthentication.isAvailableAsync().then(setAppleAvailable).catch(() => setAppleAvailable(false));
    } else {
      setAppleAvailable(false);
    }
  }, []);

  // Google sign-in
  const handleGoogle = async () => {
    try {
      setSubmitting(true);
      let redirectUrl: string;
      if (Platform.OS === 'web') {
        redirectUrl = window.location.origin + '/';
      } else {
        redirectUrl = Linking.createURL('/');
      }
      const authUrl = `https://auth.emergentagent.com/?redirect=${encodeURIComponent(redirectUrl)}`;

      if (Platform.OS === 'web') {
        window.location.href = authUrl;
        return; // navigazione: ritornerà alla pagina con session_id
      }

      const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUrl);
      if (result.type !== 'success' || !result.url) {
        return;
      }
      const url = result.url;
      const match = url.match(/[#?]session_id=([^&]+)/);
      if (!match) {
        Alert.alert('Errore', 'Impossibile recuperare la sessione Google.');
        return;
      }
      const sid = decodeURIComponent(match[1]);
      const resp = await fetch(`${API_URL}/api/auth/google/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ session_id: sid }),
      });
      if (!resp.ok) {
        const e = await resp.json().catch(() => ({}));
        throw new Error(e.detail || 'Errore login Google');
      }
      const data = await resp.json();
      await signIn(data.token, data.user);
    } catch (e: any) {
      Alert.alert('Errore', e?.message || 'Impossibile accedere con Google');
    } finally {
      setSubmitting(false);
    }
  };

  // Apple sign-in (solo iOS)
  const handleApple = async () => {
    if (Platform.OS !== 'ios' || !appleAvailable) {
      Alert.alert(
        'Non disponibile',
        Platform.OS === 'web'
          ? "L'accesso con Apple è disponibile solo sull'app per iPhone."
          : 'Accesso con Apple disponibile solo su dispositivi Apple compatibili.'
      );
      return;
    }
    try {
      setSubmitting(true);
      const credential = await AppleAuthentication.signInAsync({
        requestedScopes: [
          AppleAuthentication.AppleAuthenticationScope.FULL_NAME,
          AppleAuthentication.AppleAuthenticationScope.EMAIL,
        ],
      });
      const identityToken = credential.identityToken;
      if (!identityToken) {
        Alert.alert('Errore', "Token Apple mancante.");
        return;
      }
      const fullName = credential.fullName
        ? [credential.fullName.givenName, credential.fullName.familyName].filter(Boolean).join(' ')
        : '';
      const resp = await fetch(`${API_URL}/api/auth/apple/session`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          identity_token: identityToken,
          email: credential.email,
          full_name: fullName,
        }),
      });
      if (!resp.ok) {
        const e = await resp.json().catch(() => ({}));
        throw new Error(e.detail || 'Errore login Apple');
      }
      const data = await resp.json();
      await signIn(data.token, data.user);
    } catch (e: any) {
      if (e?.code !== 'ERR_REQUEST_CANCELED') {
        Alert.alert('Errore', e?.message || 'Impossibile accedere con Apple');
      }
    } finally {
      setSubmitting(false);
    }
  };

  // Email submit
  const handleEmailSubmit = async () => {
    if (!email.includes('@') || password.length < 6) {
      Alert.alert('Dati non validi', 'Inserisci un\'email valida e una password di almeno 6 caratteri.');
      return;
    }
    setSubmitting(true);
    try {
      const endpoint = mode === 'email-signup' ? '/api/auth/email/signup' : '/api/auth/email/login';
      const body: any = { email: email.trim().toLowerCase(), password };
      if (mode === 'email-signup' && name.trim()) body.name = name.trim();
      const resp = await fetch(`${API_URL}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!resp.ok) {
        const e = await resp.json().catch(() => ({}));
        throw new Error(e.detail || 'Errore autenticazione');
      }
      const data = await resp.json();
      await signIn(data.token, data.user);
    } catch (e: any) {
      Alert.alert('Errore', e?.message || 'Impossibile autenticarsi');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'bottom']}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={{ flex: 1 }}
      >
        <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled">
          <View style={styles.logoBox}>
            <View style={styles.logoCircle}>
              <Ionicons name="school" size={40} color="#FFFFFF" />
            </View>
            <Text style={styles.appName}>StudyFocus</Text>
            <Text style={styles.tagline}>Il tuo tutor virtuale personale</Text>
          </View>

          {mode === 'choose' && (
            <View style={styles.actionsBox}>
              {/* Google */}
              <TouchableOpacity style={styles.providerButton} onPress={handleGoogle} disabled={submitting}>
                <Ionicons name="logo-google" size={20} color="#FFFFFF" />
                <Text style={styles.providerText}>Continua con Google</Text>
              </TouchableOpacity>

              {/* Apple */}
              <TouchableOpacity
                style={[styles.providerButton, styles.appleButton, !appleAvailable && styles.disabledProvider]}
                onPress={handleApple}
                disabled={submitting}
              >
                <Ionicons name="logo-apple" size={22} color="#FFFFFF" />
                <Text style={styles.providerText}>
                  Continua con Apple{Platform.OS !== 'ios' ? ' (solo iPhone)' : ''}
                </Text>
              </TouchableOpacity>

              <View style={styles.divider}>
                <View style={styles.dividerLine} />
                <Text style={styles.dividerText}>oppure</Text>
                <View style={styles.dividerLine} />
              </View>

              <TouchableOpacity
                style={[styles.providerButton, styles.emailButton]}
                onPress={() => setMode('email-login')}
                disabled={submitting}
              >
                <Ionicons name="mail" size={20} color="#FFFFFF" />
                <Text style={styles.providerText}>Continua con Email</Text>
              </TouchableOpacity>

              <Text style={styles.disclaimer}>
                Accedendo accetti i Termini di servizio e l'Informativa sulla privacy.
              </Text>
            </View>
          )}

          {(mode === 'email-login' || mode === 'email-signup') && (
            <View style={styles.actionsBox}>
              <TouchableOpacity style={styles.backRow} onPress={() => setMode('choose')}>
                <Ionicons name="chevron-back" size={20} color="#A5B4FC" />
                <Text style={styles.backText}>Indietro</Text>
              </TouchableOpacity>

              <Text style={styles.formTitle}>
                {mode === 'email-login' ? 'Accedi con email' : 'Crea il tuo account'}
              </Text>

              {mode === 'email-signup' && (
                <TextInput
                  style={styles.input}
                  placeholder="Nome (opzionale)"
                  placeholderTextColor="#6B7280"
                  value={name}
                  onChangeText={setName}
                  autoCapitalize="words"
                  autoCorrect={false}
                />
              )}
              <TextInput
                style={styles.input}
                placeholder="Email"
                placeholderTextColor="#6B7280"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="email-address"
              />
              <TextInput
                style={styles.input}
                placeholder="Password (min 6 caratteri)"
                placeholderTextColor="#6B7280"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
              />

              <TouchableOpacity
                style={[styles.providerButton, styles.submitButton]}
                onPress={handleEmailSubmit}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={styles.providerText}>
                    {mode === 'email-login' ? 'Accedi' : 'Registrati'}
                  </Text>
                )}
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => setMode(mode === 'email-login' ? 'email-signup' : 'email-login')}
                style={styles.switchModeButton}
              >
                <Text style={styles.switchModeText}>
                  {mode === 'email-login'
                    ? 'Non hai un account? Registrati'
                    : 'Hai già un account? Accedi'}
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#0F172A' },
  scroll: { flexGrow: 1, padding: 24, justifyContent: 'center' },
  logoBox: { alignItems: 'center', marginBottom: 40 },
  logoCircle: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: '#6366F1',
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
    shadowColor: '#6366F1',
    shadowOpacity: 0.4,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 8 },
  },
  appName: { fontSize: 32, fontWeight: '800', color: '#FFFFFF', marginBottom: 6 },
  tagline: { fontSize: 14, color: '#9CA3AF' },
  actionsBox: { gap: 12 },
  providerButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 12,
    backgroundColor: '#DB4437',
    minHeight: 52,
  },
  appleButton: { backgroundColor: '#000000', borderWidth: 1, borderColor: '#374151' },
  emailButton: { backgroundColor: '#6366F1' },
  submitButton: { backgroundColor: '#6366F1', marginTop: 8 },
  disabledProvider: { opacity: 0.6 },
  providerText: { color: '#FFFFFF', fontSize: 15, fontWeight: '600' },
  divider: { flexDirection: 'row', alignItems: 'center', marginVertical: 8, gap: 12 },
  dividerLine: { flex: 1, height: 1, backgroundColor: '#374151' },
  dividerText: { color: '#6B7280', fontSize: 13 },
  disclaimer: { fontSize: 11, color: '#6B7280', textAlign: 'center', marginTop: 16, lineHeight: 16 },
  backRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 8 },
  backText: { color: '#A5B4FC', fontSize: 14, fontWeight: '500' },
  formTitle: { fontSize: 22, fontWeight: '700', color: '#FFFFFF', marginBottom: 8 },
  input: {
    backgroundColor: '#1F2937',
    borderWidth: 1,
    borderColor: '#374151',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 15,
    color: '#FFFFFF',
  },
  switchModeButton: { marginTop: 8, alignItems: 'center' },
  switchModeText: { color: '#A5B4FC', fontSize: 14 },
});
