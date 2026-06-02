import React, { useState, useRef, useEffect } from 'react';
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
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams } from 'expo-router';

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

// Lista app per nome (per inviare nomi leggibili al tutor)
const APP_NAMES: Record<string, string> = {
  '1': 'Instagram', '2': 'TikTok', '3': 'YouTube', '4': 'Facebook',
  '5': 'Twitter/X', '6': 'WhatsApp', '7': 'Snapchat', '8': 'Netflix',
  '9': 'Giochi', '10': 'Reddit',
};

// Costruisci il contesto utente leggendo da AsyncStorage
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

// Compress image to reduce size (for web)
const compressImage = (base64: string, maxWidth: number = 800): Promise<string> => {
  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      let width = img.width;
      let height = img.height;
      
      // Scale down if too large
      if (width > maxWidth) {
        height = (height * maxWidth) / width;
        width = maxWidth;
      }
      
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      ctx?.drawImage(img, 0, 0, width, height);
      
      // Compress to JPEG with 60% quality
      const compressed = canvas.toDataURL('image/jpeg', 0.6);
      resolve(compressed);
    };
    img.onerror = () => resolve(base64); // Return original on error
    img.src = base64;
  });
};

// Web file input helper with compression - supports multiple files
const pickImagesWeb = (maxCount: number): Promise<string[]> => {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp';
    input.multiple = true;
    input.onchange = async (e: any) => {
      const files = Array.from(e.target.files || []) as File[];
      if (files.length === 0) {
        resolve([]);
        return;
      }
      
      if (files.length > maxCount) {
        alert(`Puoi selezionare massimo ${maxCount} immagini.`);
        resolve([]);
        return;
      }
      
      const images: string[] = [];
      
      for (const file of files) {
        // Check file size (max 10MB each)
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
          
          const compressed = await compressImage(base64);
          images.push(compressed);
        } catch (err) {
          console.error('Error processing image:', err);
        }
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
  images?: string[]; // Multiple Base64 images
}

export default function Assistant() {
  const params = useLocalSearchParams<{ prompt?: string }>();
  const [messages, setMessages] = useState<Message[]>([
    {
      id: '1',
      role: 'assistant',
      content: 'Ciao! 👋 Sono il tuo tutor virtuale.\n\nNon sono solo un chatbot: ti conosco, vedo i tuoi progressi e ti aiuto a gestire la tua giornata.\n\nPosso:\n📚 Spiegarti concetti e fare riassunti\n🎯 Proporti quiz di ripasso (matematica, italiano, storia...)\n🌳 Suggerirti pause attive quando passi troppo tempo sullo schermo\n📸 Analizzare foto di appunti (fino a 20!)\n💪 Motivarti e darti consigli su misura\n\nCosa vuoi fare oggi?',
      timestamp: new Date(),
    },
  ]);
  const [inputText, setInputText] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [selectedImages, setSelectedImages] = useState<string[]>([]);
  const [sessionId] = useState(() => `session_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`);
  const autoPromptHandled = useRef(false);

  const scrollViewRef = useRef<ScrollView>(null);

  useEffect(() => {
    // Request permissions on mount
    requestPermissions();
  }, []);

  // Gestisci prompt automatici dalle quick actions dell'index
  useEffect(() => {
    if (autoPromptHandled.current) return;
    if (!params.prompt) return;
    autoPromptHandled.current = true;

    let autoMsg = '';
    if (params.prompt === 'quiz') {
      autoMsg = 'Proponimi un mini quiz di ripasso scolastico (3 domande). Chiedimi prima la materia che preferisco.';
    } else if (params.prompt === 'pausa') {
      autoMsg = 'Suggeriscimi una pausa attiva da fare adesso (5-10 minuti), possibilmente all\'aria aperta, e dimmi perché mi fa bene.';
    }
    if (autoMsg) {
      // Pre-popola input e invia in automatico
      setInputText(autoMsg);
      setTimeout(() => {
        sendMessageWithText(autoMsg);
      }, 400);
    }
  }, [params.prompt]);

  const requestPermissions = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(
        'Permesso necessario',
        'Per caricare immagini, è necessario il permesso di accesso alla galleria.',
        [{ text: 'OK' }]
      );
    }
  };

  const pickImages = async () => {
    const remainingSlots = MAX_IMAGES - selectedImages.length;
    if (remainingSlots <= 0) {
      Alert.alert('Limite raggiunto', `Puoi selezionare massimo ${MAX_IMAGES} immagini.`);
      return;
    }

    try {
      // Use web file picker on web platform
      if (Platform.OS === 'web') {
        const newImages = await pickImagesWeb(remainingSlots);
        if (newImages.length > 0) {
          setSelectedImages(prev => [...prev, ...newImages].slice(0, MAX_IMAGES));
          console.log('Images loaded:', newImages.length);
        }
        return;
      }

      // Use native image picker on mobile (multiple selection)
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsMultipleSelection: true,
        selectionLimit: remainingSlots,
        quality: 0.5,
        base64: true,
      });

      if (!result.canceled && result.assets.length > 0) {
        const newImages = result.assets
          .filter(asset => asset.base64)
          .map(asset => `data:image/jpeg;base64,${asset.base64}`);
        setSelectedImages(prev => [...prev, ...newImages].slice(0, MAX_IMAGES));
      }
    } catch (error) {
      console.error('Error picking images:', error);
      Alert.alert('Errore', 'Impossibile selezionare le immagini. Riprova.');
    }
  };

  const takePhoto = async () => {
    if (selectedImages.length >= MAX_IMAGES) {
      Alert.alert('Limite raggiunto', `Puoi selezionare massimo ${MAX_IMAGES} immagini.`);
      return;
    }

    try {
      // Camera not available on web
      if (Platform.OS === 'web') {
        Alert.alert('Non disponibile', 'La fotocamera non è disponibile sul web. Usa "Scegli dalla galleria".');
        return;
      }
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permesso necessario', 'Per scattare foto è necessario il permesso della fotocamera.');
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        quality: 0.5,
        base64: true,
      });

      if (!result.canceled && result.assets[0].base64) {
        setSelectedImages(prev => [...prev, `data:image/jpeg;base64,${result.assets[0].base64}`].slice(0, MAX_IMAGES));
      }
    } catch (error) {
      console.error('Error taking photo:', error);
      Alert.alert('Errore', 'Impossibile scattare la foto. Riprova.');
    }
  };

  const removeImage = (index: number) => {
    setSelectedImages(prev => prev.filter((_, i) => i !== index));
  };

  const clearAllImages = () => {
    setSelectedImages([]);
  };

  const sendMessage = async () => {
    await sendMessageWithText(inputText.trim());
  };

  const sendMessageWithText = async (overrideText: string) => {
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
      // Create abort controller for timeout (longer for multiple images)
      const controller = new AbortController();
      const timeoutMs = 60000 + (imagesToSend.length * 10000); // Base 60s + 10s per image
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

      // Costruisci contesto utente per il tutor
      const userContext = await buildUserContext();

      const response = await fetch(`${API_URL}/api/chat`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: userMessage.content,
          session_id: sessionId,
          images_base64: imagesToSend.length > 0 ? imagesToSend : null,
          user_context: userContext,
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        throw new Error(errorData.detail || `Errore server: ${response.status}`);
      }

      const data = await response.json();

      const assistantMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: data.response,
        timestamp: new Date(),
      };

      setMessages(prev => [...prev, assistantMessage]);
    } catch (error: any) {
      console.error('Error sending message:', error);
      let errorText = 'Mi dispiace, si è verificato un errore. Riprova più tardi.';
      
      if (error.name === 'AbortError') {
        errorText = 'La richiesta ha impiegato troppo tempo. Riprova con meno immagini o una domanda più semplice.';
      } else if (error.message) {
        errorText = `Errore: ${error.message}`;
      }
      
      const errorMessage: Message = {
        id: (Date.now() + 1).toString(),
        role: 'assistant',
        content: errorText,
        timestamp: new Date(),
      };
      setMessages(prev => [...prev, errorMessage]);
    } finally {
      setIsLoading(false);
    }
  };

  const showImageOptions = () => {
    // On web, directly open file picker
    if (Platform.OS === 'web') {
      pickImages();
      return;
    }
    
    // On mobile, show options
    Alert.alert(
      'Aggiungi immagini',
      `Puoi aggiungere fino a ${MAX_IMAGES - selectedImages.length} immagini`,
      [
        { text: 'Scatta foto', onPress: takePhoto },
        { text: 'Scegli dalla galleria', onPress: pickImages },
        { text: 'Annulla', style: 'cancel' },
      ]
    );
  };

  const renderMessage = (message: Message) => {
    const isUser = message.role === 'user';

    return (
      <View
        key={message.id}
        style={[
          styles.messageContainer,
          isUser ? styles.userMessageContainer : styles.assistantMessageContainer,
        ]}
      >
        {!isUser && (
          <View style={styles.avatarContainer}>
            <Ionicons name="school" size={20} color="#6366F1" />
          </View>
        )}
        <View
          style={[
            styles.messageBubble,
            isUser ? styles.userBubble : styles.assistantBubble,
          ]}
        >
          {message.images && message.images.length > 0 && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.messageImagesContainer}>
              {message.images.map((img, idx) => (
                <Image
                  key={idx}
                  source={{ uri: img }}
                  style={styles.messageImage}
                  resizeMode="cover"
                />
              ))}
            </ScrollView>
          )}
          <Text style={[styles.messageText, isUser && styles.userMessageText]}>
            {message.content}
          </Text>
        </View>
      </View>
    );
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
          <Ionicons name="school" size={28} color="#6366F1" />
          <View style={styles.headerText}>
            <Text style={styles.headerTitle}>Assistente Studio</Text>
            <Text style={styles.headerSubtitle}>Powered by Gemini AI</Text>
          </View>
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
              <Text style={styles.loadingText}>Sto analizzando{selectedImages.length > 1 ? ` ${selectedImages.length} immagini` : ''}...</Text>
            </View>
          )}
        </ScrollView>

        {/* Selected Images Preview */}
        {selectedImages.length > 0 && (
          <View style={styles.imagePreviewContainer}>
            <View style={styles.imagePreviewHeader}>
              <Text style={styles.imagePreviewTitle}>{selectedImages.length}/{MAX_IMAGES} immagini</Text>
              <TouchableOpacity onPress={clearAllImages}>
                <Text style={styles.clearAllText}>Rimuovi tutte</Text>
              </TouchableOpacity>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.imagePreviewScroll}>
              {selectedImages.map((img, index) => (
                <View key={index} style={styles.imagePreviewItem}>
                  <Image
                    source={{ uri: img }}
                    style={styles.imagePreview}
                    resizeMode="cover"
                  />
                  <TouchableOpacity style={styles.removeImageButton} onPress={() => removeImage(index)}>
                    <Ionicons name="close-circle" size={20} color="#EF4444" />
                  </TouchableOpacity>
                </View>
              ))}
            </ScrollView>
          </View>
        )}

        {/* Input Area */}
        <View style={styles.inputContainer}>
          <TouchableOpacity style={styles.attachButton} onPress={showImageOptions}>
            <Ionicons name={Platform.OS === 'web' ? 'images' : 'camera'} size={24} color="#6366F1" />
            {selectedImages.length > 0 && (
              <View style={styles.imageBadge}>
                <Text style={styles.imageBadgeText}>{selectedImages.length}</Text>
              </View>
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
            style={[
              styles.sendButton,
              (!inputText.trim() && selectedImages.length === 0) && styles.sendButtonDisabled,
            ]}
            onPress={sendMessage}
            disabled={(!inputText.trim() && selectedImages.length === 0) || isLoading}
          >
            <Ionicons
              name="send"
              size={20}
              color={(!inputText.trim() && selectedImages.length === 0) ? '#6B7280' : '#FFFFFF'}
            />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#111827',
  },
  keyboardView: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#374151',
    gap: 12,
  },
  headerText: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#FFFFFF',
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#9CA3AF',
  },
  messagesContainer: {
    flex: 1,
  },
  messagesContent: {
    padding: 16,
  },
  messageContainer: {
    flexDirection: 'row',
    marginBottom: 16,
  },
  userMessageContainer: {
    justifyContent: 'flex-end',
  },
  assistantMessageContainer: {
    justifyContent: 'flex-start',
  },
  avatarContainer: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#1F2937',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 8,
  },
  messageBubble: {
    maxWidth: '80%',
    padding: 12,
    borderRadius: 16,
  },
  userBubble: {
    backgroundColor: '#6366F1',
    borderBottomRightRadius: 4,
  },
  assistantBubble: {
    backgroundColor: '#1F2937',
    borderBottomLeftRadius: 4,
  },
  messageText: {
    fontSize: 15,
    color: '#FFFFFF',
    lineHeight: 22,
  },
  userMessageText: {
    color: '#FFFFFF',
  },
  messageImage: {
    width: 200,
    height: 150,
    borderRadius: 8,
    marginBottom: 8,
  },
  loadingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 12,
    gap: 8,
  },
  loadingText: {
    color: '#9CA3AF',
    fontSize: 14,
  },
  imagePreviewContainer: {
    padding: 12,
    backgroundColor: '#1F2937',
    borderTopWidth: 1,
    borderTopColor: '#374151',
  },
  imagePreview: {
    width: 80,
    height: 80,
    borderRadius: 8,
  },
  removeImageButton: {
    position: 'absolute',
    top: 4,
    right: 4,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    padding: 12,
    paddingBottom: Platform.OS === 'ios' ? 12 : 12,
    backgroundColor: '#1F2937',
    borderTopWidth: 1,
    borderTopColor: '#374151',
    gap: 8,
  },
  attachButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#374151',
    borderRadius: 22,
  },
  input: {
    flex: 1,
    backgroundColor: '#374151',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 16,
    color: '#FFFFFF',
    maxHeight: 100,
  },
  sendButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#6366F1',
    borderRadius: 22,
  },
  sendButtonDisabled: {
    backgroundColor: '#374151',
  },
});
