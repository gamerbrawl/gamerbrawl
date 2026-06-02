import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
  Image,
  Alert,
  Animated,
  Pressable,
  Dimensions,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useAuth, authHeaders } from '../src/utils/AuthContext';
import { getAvatarPreset } from '../src/utils/avatars';

const API_URL = process.env.EXPO_PUBLIC_BACKEND_URL || '';
const MAX_IMAGES = 20;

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

const APP_NAMES: Record<string, string> = {
  '1': 'Instagram', '2': 'TikTok', '3': 'YouTube', '4': 'Facebook',
  '5': 'Twitter/X', '6': 'WhatsApp', '7': 'Snapchat', '8': 'Netflix',
  '9': 'Giochi', '10': 'Reddit',
};

const buildUserContext = async () => {
  try {
    const [points, totalTime, blockedAppsRaw, screenToday, lastSession, currentSession, isStudying] = await Promise.all([
      AsyncStorage.getItem(STORAGE_KEYS.POINTS),
      AsyncStorage.getItem(STORAGE_KEYS.TOTAL_STUDY_TIME),
      AsyncStorage.getItem(STORAGE_KEYS.BLOCKED_APPS),
      AsyncStorage.getItem(STORAGE_KEYS.SCREEN_TIME_TODAY),
      AsyncStorage.getItem(STORAGE_KEYS.LAST_SESSION_MIN),
      AsyncStorage.getItem(STORAGE_KEYS.CURRENT_SESSION),
      AsyncStorage.getItem(STORAGE_KEYS.IS_STUDYING),
    ]);
    const blockedIds: string[] = blockedAppsRaw ? JSON.parse(blockedAppsRaw) : [];
    const blockedNames = blockedIds.map(id => APP_NAMES[id] || id);
    return {
      total_points: points ? parseInt(points, 10) : 0,
      total_study_seconds: totalTime ? parseInt(totalTime, 10) : 0,
      current_session_seconds: currentSession ? parseInt(currentSession, 10) : 0,
      is_studying: isStudying === 'true',
      blocked_apps: blockedNames,
      screen_time_today_seconds: screenToday ? parseInt(screenToday, 10) : 0,
      last_study_session_minutes: lastSession ? parseInt(lastSession, 10) : 0,
    };
  } catch (e) {
    console.error('Error building user context:', e);
    return null;
  }
};

const compressImage = (base64: string, maxWidth: number = 800): Promise<string> => {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;
      if (width > maxWidth) {
        height = (height * maxWidth) / width;
        width = maxWidth;
      }
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, width, height);
      resolve(canvas.toDataURL('image/jpeg', 0.6));
    };
    img.onerror = () => resolve(base64);
    img.src = base64;
  });
};

const pickImagesWeb = (maxCount: number): Promise<string[]> => {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp';
    input.multiple = true;
    input.onchange = async (e: any) => {
      const files = Array.from(e.target.files || []) as File[];
      if (files.length === 0) { resolve([]); return; }
      if (files.length > maxCount) {
        alert(`Puoi selezionare massimo ${maxCount} immagini.`);
        resolve([]); return;
      }
      const images: string[] = [];
      for (const file of files) {
        if (file.size > 10 * 1024 * 1024) {
          alert(`L'immagine "${file.name}" è troppo grande (max 10MB). Saltata.`);
          continue;
        }
        try {
          const base64 = await new Promise<string>((res, rej) => {
            const reader = new FileReader();
            reader.onload = () => res(reader.result as string);
            reader.onerror = () => rej(new Error('Read error'));
            reader.readAsDataURL(file);
          });
          images.push(await compressImage(base64));
        } catch (err) { console.error('Error processing image:', err); }
      }
      resolve(images);
    };
    input.click();
  });
};

interface Message {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: Date;
  images?: string[];
}

interface ChatItem {
  chat_id: string;
  title: string;
  updated_at: string;
  message_count: number;
}

const WELCOME_MESSAGE: Message = {
  id: 'welcome',
  role: 'assistant',
  content: 'Ciao! 👋 Sono il tuo tutor virtuale.\n\nNon sono solo un chatbot: ti conosco, vedo i tuoi progressi e ti aiuto a gestire la tua giornata.\n\nPosso:\n📚 Spiegarti concetti e fare riassunti\n🎯 Proporti quiz di ripasso\n🌳 Suggerirti pause attive\n📸 Analizzare foto di appunti (fino a 20!)\n\nCosa vuoi fare oggi?',
  timestamp: new Date(),
};

export default function Assistant() {
  const params = useLocalSearchParams<{ prompt?: string }>();
  const router = useRouter();
  const { token, user, signOut } = useAuth();
  const [messages, setMessages] = useState<Message[]>([WELCOME_MESSAGE]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [selectedImages, setSelectedImages] = useState<string[]>([]);
  const [currentChatId, setCurrentChatId] = useState<string | null>(null);
  const [chats, setChats] = useState<ChatItem[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [loadingChats, setLoadingChats] = useState(false);
  const autoPromptHandled = useRef(false);
  const scrollViewRef = useRef<ScrollView>(null);

  const drawerWidth = Math.min(Dimensions.get('window').width * 0.82, 340);
  const slideAnim = useRef(new Animated.Value(-drawerWidth)).current;

  useEffect(() => { requestPermissions(); }, []);
  useEffect(() => { if (token) loadChats(); }, [token]);

  useEffect(() => {
    Animated.timing(slideAnim, {
      toValue: drawerOpen ? 0 : -drawerWidth,
      duration: 260,
      useNativeDriver: false,
    }).start();
  }, [drawerOpen]);

  // Auto prompt
  useEffect(() => {
    if (autoPromptHandled.current) return;
    if (!params.prompt) return;
    autoPromptHandled.current = true;
    let autoMsg = '';
    if (params.prompt === 'quiz') autoMsg = 'Proponimi un mini quiz di ripasso scolastico (3 domande). Chiedimi prima la materia che preferisco.';
    else if (params.prompt === 'pausa') autoMsg = "Suggeriscimi una pausa attiva da fare adesso (5-10 minuti), possibilmente all'aria aperta, e dimmi perché mi fa bene.";
    if (autoMsg) {
      setInputText(autoMsg);
      setTimeout(() => { sendMessageWithText(autoMsg); }, 400);
    }
  }, [params.prompt]);

  const requestPermissions = async () => {
    if (Platform.OS === 'web') return;
    try { await ImagePicker.requestMediaLibraryPermissionsAsync(); } catch {}
  };

  const loadChats = useCallback(async () => {
    if (!token) return;
    try {
      setLoadingChats(true);
      const resp = await fetch(`${API_URL}/api/chats`, { headers: authHeaders(token) });
      if (resp.ok) {
        const data = await resp.json();
        setChats(data.chats || []);
      }
    } catch (e) { console.log('Load chats failed:', e); }
    finally { setLoadingChats(false); }
  }, [token]);

  const openChat = useCallback(async (chatId: string) => {
    if (!token) return;
    try {
      setIsLoading(true);
      setDrawerOpen(false);
      const resp = await fetch(`${API_URL}/api/chats/${chatId}/messages`, { headers: authHeaders(token) });
      if (resp.ok) {
        const data = await resp.json();
        const loaded: Message[] = (data.messages || []).map((m: any, idx: number) => ({
          id: m.message_id || `m_${idx}`,
          role: m.role,
          content: m.content,
          timestamp: new Date(m.created_at),
        }));
        setMessages(loaded.length > 0 ? loaded : [WELCOME_MESSAGE]);
        setCurrentChatId(chatId);
      }
    } catch (e) { console.error('Open chat failed:', e); }
    finally { setIsLoading(false); }
  }, [token]);

  const newChat = useCallback(() => {
    setCurrentChatId(null);
    setMessages([WELCOME_MESSAGE]);
    setSelectedImages([]);
    setDrawerOpen(false);
  }, []);

  const deleteChat = useCallback((chatId: string, title: string) => {
    const doDelete = async () => {
      try {
        await fetch(`${API_URL}/api/chats/${chatId}`, { method: 'DELETE', headers: authHeaders(token) });
        setChats(prev => prev.filter(c => c.chat_id !== chatId));
        if (chatId === currentChatId) newChat();
      } catch (e) { console.error('Delete failed:', e); }
    };
    if (Platform.OS === 'web') {
      if (window.confirm(`Eliminare la chat "${title}"?`)) doDelete();
    } else {
      Alert.alert('Eliminare chat?', `Vuoi eliminare "${title}"? L'azione è irreversibile.`, [
        { text: 'Annulla', style: 'cancel' },
        { text: 'Elimina', style: 'destructive', onPress: doDelete },
      ]);
    }
  }, [token, currentChatId, newChat]);

  const pickImages = async () => {
    const remaining = MAX_IMAGES - selectedImages.length;
    if (remaining <= 0) { Alert.alert('Limite raggiunto', `Max ${MAX_IMAGES} immagini.`); return; }
    try {
      if (Platform.OS === 'web') {
        const newImages = await pickImagesWeb(remaining);
        if (newImages.length > 0) setSelectedImages(prev => [...prev, ...newImages].slice(0, MAX_IMAGES));
        return;
      }
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsMultipleSelection: true,
        selectionLimit: remaining,
        quality: 0.5,
        base64: true,
      });
      if (!result.canceled && result.assets.length > 0) {
        const newImages = result.assets.filter(a => a.base64).map(a => `data:image/jpeg;base64,${a.base64}`);
        setSelectedImages(prev => [...prev, ...newImages].slice(0, MAX_IMAGES));
      }
    } catch (e) { console.error(e); Alert.alert('Errore', 'Impossibile selezionare le immagini.'); }
  };

  const takePhoto = async () => {
    if (selectedImages.length >= MAX_IMAGES) { Alert.alert('Limite raggiunto', `Max ${MAX_IMAGES} immagini.`); return; }
    try {
      if (Platform.OS === 'web') { Alert.alert('Non disponibile', "La fotocamera non è disponibile sul web."); return; }
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') { Alert.alert('Permesso necessario', 'Per scattare foto serve il permesso fotocamera.'); return; }
      const result = await ImagePicker.launchCameraAsync({ allowsEditing: true, quality: 0.5, base64: true });
      if (!result.canceled && result.assets[0].base64) {
        setSelectedImages(prev => [...prev, `data:image/jpeg;base64,${result.assets[0].base64}`].slice(0, MAX_IMAGES));
      }
    } catch (e) { console.error(e); Alert.alert('Errore', 'Impossibile scattare la foto.'); }
  };

  const removeImage = (i: number) => setSelectedImages(prev => prev.filter((_, idx) => idx !== i));
  const clearAllImages = () => setSelectedImages([]);

  const sendMessage = async () => { await sendMessageWithText(inputText.trim()); };

  const sendMessageWithText = async (overrideText: string) => {
    if (!token) { Alert.alert('Sessione scaduta', 'Effettua di nuovo l\'accesso.'); return; }
    const textToSend = overrideText;
    if (!textToSend && selectedImages.length === 0) return;

    const userMessage: Message = {
      id: Date.now().toString(),
      role: 'user',
      content: textToSend || (selectedImages.length > 0 ? `Analizza ${selectedImages.length === 1 ? 'questa immagine' : 'queste ' + selectedImages.length + ' immagini'}` : ''),
      timestamp: new Date(),
      images: selectedImages.length > 0 ? [...selectedImages] : undefined,
    };
    setMessages(prev => [...prev, userMessage]);
    setInputText('');
    const imagesToSend = [...selectedImages];
    setSelectedImages([]);
    setIsLoading(true);

    try {
      const controller = new AbortController();
      const timeoutMs = 60000 + (imagesToSend.length * 10000);
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      const userContext = await buildUserContext();

      const resp = await fetch(`${API_URL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...authHeaders(token) },
        body: JSON.stringify({
          message: userMessage.content,
          chat_id: currentChatId,
          images_base64: imagesToSend.length > 0 ? imagesToSend : null,
          user_context: userContext,
        }),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      if (!resp.ok) {
        const errorData = await resp.json().catch(() => ({}));
        throw new Error(errorData.detail || `Errore server: ${resp.status}`);
      }
      const data = await resp.json();
      const assistantMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: data.response,
        timestamp: new Date(),
      };
      setMessages(prev => [...prev, assistantMessage]);
      if (data.chat_id) {
        setCurrentChatId(data.chat_id);
        // refresh sidebar list
        loadChats();
      }
    } catch (e: any) {
      console.error('Error sending message:', e);
      let txt = 'Mi dispiace, si è verificato un errore. Riprova più tardi.';
      if (e.name === 'AbortError') txt = 'Troppo tempo. Riprova con meno immagini o domande più semplici.';
      else if (e.message) txt = `Errore: ${e.message}`;
      setMessages(prev => [...prev, { id: (Date.now() + 1).toString(), role: 'assistant', content: txt, timestamp: new Date() }]);
    } finally {
      setIsLoading(false);
    }
  };

  const showImageOptions = () => {
    if (Platform.OS === 'web') { pickImages(); return; }
    Alert.alert('Aggiungi immagini', `Puoi aggiungere fino a ${MAX_IMAGES - selectedImages.length} immagini`, [
      { text: 'Scatta foto', onPress: takePhoto },
      { text: 'Scegli dalla galleria', onPress: pickImages },
      { text: 'Annulla', style: 'cancel' },
    ]);
  };

  const renderMessage = (message: Message) => {
    const isUser = message.role === 'user';
    return (
      <View key={message.id} style={[styles.messageContainer, isUser ? styles.userMessageContainer : styles.assistantMessageContainer]}>
        {!isUser && (
          <View style={styles.avatarContainer}>
            <Ionicons name="school" size={20} color="#6366F1" />
          </View>
        )}
        <View style={[styles.messageBubble, isUser ? styles.userBubble : styles.assistantBubble]}>
          {message.images && message.images.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.messageImagesContainer}>
              {message.images.map((img, idx) => (
                <Image key={idx} source={{ uri: img }} style={styles.messageImage} resizeMode="cover" />
              ))}
            </ScrollView>
          )}
          <Text style={[styles.messageText, isUser && styles.userMessageText]}>{message.content}</Text>
        </View>
      </View>
    );
  };

  const formatChatDate = (iso: string) => {
    try {
      const d = new Date(iso);
      const now = new Date();
      const diffMs = now.getTime() - d.getTime();
      const diffHr = diffMs / 1000 / 3600;
      if (diffHr < 24) return d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
      if (diffHr < 24 * 7) return d.toLocaleDateString('it-IT', { weekday: 'short' });
      return d.toLocaleDateString('it-IT', { day: '2-digit', month: 'short' });
    } catch { return ''; }
  };

  return (
    <SafeAreaView style={styles.container}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardView}
        keyboardVerticalOffset={Platform.OS === 'ios' ? 0 : 25}
      >
        {/* Header */}
        <View style={styles.header}>
          <TouchableOpacity onPress={() => setDrawerOpen(true)} style={styles.menuButton} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="menu" size={26} color="#FFFFFF" />
          </TouchableOpacity>
          <View style={styles.headerCenter}>
            <Ionicons name="school" size={22} color="#6366F1" />
            <Text style={styles.headerTitle}>Tutor Virtuale</Text>
          </View>
          <TouchableOpacity onPress={newChat} style={styles.menuButton} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
            <Ionicons name="create-outline" size={24} color="#FFFFFF" />
          </TouchableOpacity>
        </View>

        {/* Messages */}
        <ScrollView
          ref={scrollViewRef}
          style={styles.messagesContainer}
          contentContainerStyle={styles.messagesContent}
          onContentSizeChange={() => scrollViewRef.current?.scrollToEnd({ animated: true })}
        >
          {messages.map(renderMessage)}
          {isLoading && (
            <View style={styles.loadingContainer}>
              <ActivityIndicator size="small" color="#6366F1" />
              <Text style={styles.loadingText}>Sto pensando{selectedImages.length > 1 ? ` su ${selectedImages.length} immagini` : ''}...</Text>
            </View>
          )}
        </ScrollView>

        {/* Selected images preview */}
        {selectedImages.length > 0 && (
          <View style={styles.imagePreviewContainer}>
            <View style={styles.imagePreviewHeader}>
              <Text style={styles.imagePreviewTitle}>{selectedImages.length}/{MAX_IMAGES} immagini</Text>
              <TouchableOpacity onPress={clearAllImages}><Text style={styles.clearAllText}>Rimuovi tutte</Text></TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.imagePreviewScroll}>
              {selectedImages.map((img, index) => (
                <View key={index} style={styles.imagePreviewItem}>
                  <Image source={{ uri: img }} style={styles.imagePreview} resizeMode="cover" />
                  <TouchableOpacity style={styles.removeImageButton} onPress={() => removeImage(index)}>
                    <Ionicons name="close-circle" size={20} color="#EF4444" />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Input */}
        <View style={styles.inputContainer}>
          <TouchableOpacity style={styles.attachButton} onPress={showImageOptions}>
            <Ionicons name={Platform.OS === 'web' ? 'images' : 'camera'} size={24} color="#6366F1" />
            {selectedImages.length > 0 && (
              <View style={styles.imageBadge}><Text style={styles.imageBadgeText}>{selectedImages.length}</Text></View>
            )}
          </TouchableOpacity>
          <TextInput
            style={styles.input}
            value={inputText}
            onChangeText={setInputText}
            placeholder="Scrivi un messaggio..."
            placeholderTextColor="#6B7280"
            multiline
            maxLength={2000}
          />
          <TouchableOpacity
            style={[styles.sendButton, (!inputText.trim() && selectedImages.length === 0) && styles.sendButtonDisabled]}
            onPress={sendMessage}
            disabled={(!inputText.trim() && selectedImages.length === 0) || isLoading}
          >
            <Ionicons name="send" size={20} color={(!inputText.trim() && selectedImages.length === 0) ? '#6B7280' : '#FFFFFF'} />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {/* DRAWER */}
      {drawerOpen && (
        <Pressable style={styles.drawerOverlay} onPress={() => setDrawerOpen(false)} />
      )}
      <Animated.View style={[styles.drawer, { width: drawerWidth, left: slideAnim }]}>
        <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom', 'left']}>
          <View style={styles.drawerHeader}>
            <View style={styles.drawerUserBox}>
              <View style={styles.drawerAvatar}>
                {(() => {
                  const preset = getAvatarPreset(user?.avatar_id);
                  if (preset) return <View style={[styles.drawerAvatar, { backgroundColor: preset.bg }]}><Ionicons name={preset.icon} size={22} color="#FFFFFF" /></View>;
                  if (user?.picture) return <Image source={{ uri: user.picture }} style={styles.drawerAvatarImg} />;
                  return <Text style={styles.drawerAvatarText}>{(user?.name || user?.email || 'U').slice(0, 1).toUpperCase()}</Text>;
                })()}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.drawerUserName} numberOfLines={1}>{user?.name || 'Utente'}</Text>
                <Text style={styles.drawerUserEmail} numberOfLines={1}>{user?.email}</Text>
              </View>
              <TouchableOpacity onPress={() => setDrawerOpen(false)} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
                <Ionicons name="close" size={24} color="#9CA3AF" />
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={styles.newChatButton} onPress={newChat}>
              <Ionicons name="add-circle" size={20} color="#FFFFFF" />
              <Text style={styles.newChatText}>Nuova chat</Text>
            </TouchableOpacity>
          </View>

          <Text style={styles.drawerSectionTitle}>Cronologia chat</Text>
          <ScrollView
            style={styles.drawerList}
            refreshControl={<RefreshControl refreshing={loadingChats} onRefresh={loadChats} tintColor="#6366F1" />}
          >
            {chats.length === 0 && !loadingChats && (
              <Text style={styles.emptyChatsText}>Nessuna chat ancora. Inizia a parlare con il tuo tutor!</Text>
            )}
            {chats.map(c => (
              <View key={c.chat_id} style={[styles.chatItem, currentChatId === c.chat_id && styles.chatItemActive]}>
                <TouchableOpacity style={styles.chatItemMain} onPress={() => openChat(c.chat_id)}>
                  <Ionicons name="chatbubble-outline" size={18} color="#A5B4FC" />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.chatItemTitle} numberOfLines={1}>{c.title || 'Chat'}</Text>
                    <Text style={styles.chatItemMeta}>{formatChatDate(c.updated_at)} · {c.message_count} msg</Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity style={styles.chatItemDelete} onPress={() => deleteChat(c.chat_id, c.title || 'Chat')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
                  <Ionicons name="trash-outline" size={18} color="#EF4444" />
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>

          <TouchableOpacity style={styles.logoutButton} onPress={() => { setDrawerOpen(false); router.push('/profile'); }}>
            <Ionicons name="person-circle-outline" size={20} color="#A5B4FC" />
            <Text style={[styles.logoutText, { color: '#A5B4FC' }]}>Profilo e impostazioni</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.logoutButton} onPress={() => { setDrawerOpen(false); signOut(); }}>
            <Ionicons name="log-out-outline" size={20} color="#EF4444" />
            <Text style={styles.logoutText}>Esci</Text>
          </TouchableOpacity>
        </SafeAreaView>
      </Animated.View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#111827' },
  keyboardView: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    paddingHorizontal: 14,
    borderBottomWidth: 1,
    borderBottomColor: '#374151',
    gap: 6,
  },
  menuButton: { width: 36, height: 36, justifyContent: 'center', alignItems: 'center', borderRadius: 18 },
  headerCenter: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  messagesContainer: { flex: 1 },
  messagesContent: { padding: 16, paddingBottom: 8 },
  messageContainer: { flexDirection: 'row', marginBottom: 16 },
  userMessageContainer: { justifyContent: 'flex-end' },
  assistantMessageContainer: { justifyContent: 'flex-start' },
  avatarContainer: { width: 36, height: 36, borderRadius: 18, backgroundColor: '#1F2937', justifyContent: 'center', alignItems: 'center', marginRight: 8 },
  messageBubble: { maxWidth: '80%', padding: 12, borderRadius: 16 },
  userBubble: { backgroundColor: '#6366F1', borderBottomRightRadius: 4 },
  assistantBubble: { backgroundColor: '#1F2937', borderBottomLeftRadius: 4 },
  messageText: { fontSize: 15, color: '#FFFFFF', lineHeight: 22 },
  userMessageText: { color: '#FFFFFF' },
  messageImagesContainer: { marginBottom: 6 },
  messageImage: { width: 160, height: 120, borderRadius: 8, marginRight: 6 },
  loadingContainer: { flexDirection: 'row', alignItems: 'center', padding: 12, gap: 8 },
  loadingText: { color: '#9CA3AF', fontSize: 14 },
  imagePreviewContainer: { padding: 12, backgroundColor: '#1F2937', borderTopWidth: 1, borderTopColor: '#374151' },
  imagePreviewHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  imagePreviewTitle: { color: '#9CA3AF', fontSize: 13, fontWeight: '600' },
  clearAllText: { color: '#EF4444', fontSize: 13, fontWeight: '600' },
  imagePreviewScroll: { },
  imagePreviewItem: { marginRight: 8, position: 'relative' },
  imagePreview: { width: 80, height: 80, borderRadius: 8 },
  removeImageButton: { position: 'absolute', top: -2, right: -2, backgroundColor: '#1F2937', borderRadius: 10 },
  inputContainer: {
    flexDirection: 'row', alignItems: 'flex-end',
    padding: 12, paddingBottom: Platform.OS === 'ios' ? 12 : 12,
    backgroundColor: '#1F2937', borderTopWidth: 1, borderTopColor: '#374151', gap: 8,
  },
  attachButton: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center', backgroundColor: '#374151', borderRadius: 22, position: 'relative' },
  imageBadge: { position: 'absolute', top: -4, right: -4, backgroundColor: '#EF4444', minWidth: 18, height: 18, borderRadius: 9, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4 },
  imageBadgeText: { color: '#FFFFFF', fontSize: 10, fontWeight: '700' },
  input: { flex: 1, backgroundColor: '#374151', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 10, fontSize: 16, color: '#FFFFFF', maxHeight: 100 },
  sendButton: { width: 44, height: 44, justifyContent: 'center', alignItems: 'center', backgroundColor: '#6366F1', borderRadius: 22 },
  sendButtonDisabled: { backgroundColor: '#374151' },

  // Drawer
  drawerOverlay: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  drawer: {
    position: 'absolute', top: 0, bottom: 0,
    backgroundColor: '#0F172A',
    borderRightWidth: 1, borderRightColor: '#1F2937',
    shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 20, shadowOffset: { width: 4, height: 0 },
    elevation: 16,
  },
  drawerHeader: { padding: 16, borderBottomWidth: 1, borderBottomColor: '#1F2937' },
  drawerUserBox: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14 },
  drawerAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#6366F1', justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  drawerAvatarImg: { width: 44, height: 44 },
  drawerAvatarText: { color: '#FFFFFF', fontWeight: '700', fontSize: 18 },
  drawerUserName: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  drawerUserEmail: { color: '#9CA3AF', fontSize: 12, marginTop: 2 },
  newChatButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    backgroundColor: '#6366F1', paddingVertical: 11, borderRadius: 12,
  },
  newChatText: { color: '#FFFFFF', fontSize: 14, fontWeight: '700' },
  drawerSectionTitle: { color: '#6B7280', fontSize: 11, fontWeight: '700', letterSpacing: 1, textTransform: 'uppercase', paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 },
  drawerList: { flex: 1, paddingHorizontal: 8 },
  emptyChatsText: { color: '#6B7280', fontSize: 13, textAlign: 'center', padding: 24, lineHeight: 20 },
  chatItem: { flexDirection: 'row', alignItems: 'center', borderRadius: 10, marginBottom: 4 },
  chatItemActive: { backgroundColor: '#1E1B4B' },
  chatItemMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 },
  chatItemTitle: { color: '#FFFFFF', fontSize: 14, fontWeight: '500' },
  chatItemMeta: { color: '#6B7280', fontSize: 11, marginTop: 2 },
  chatItemDelete: { paddingHorizontal: 12, paddingVertical: 10 },
  logoutButton: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    margin: 16, padding: 12, borderRadius: 12,
    backgroundColor: '#1F2937', borderWidth: 1, borderColor: '#374151',
  },
  logoutText: { color: '#EF4444', fontWeight: '600', fontSize: 14 },
});
