// lib/compliance.ts
// Play Store & GDPR compliance constants and AsyncStorage acceptance helpers.

import AsyncStorage from '@react-native-async-storage/async-storage';

export const PRIVACY_POLICY_URL =
  process.env.EXPO_PUBLIC_PRIVACY_POLICY_URL ||
  'https://priyanshukr-2027.github.io/Nutritrack-AI/privacy.html';

export const MEDICAL_DISCLAIMER = `NutriTrack AI is for informational and fitness tracking purposes only.

NOT A SUBSTITUTE FOR:
• Professional medical advice
• Diagnosis or treatment of medical conditions
• Dietitian or nutritionist consultation
• Diabetes management or insulin dosing
• Treatment of eating disorders

ACCURACY LIMITATIONS:
• AI food detection may not be 100% accurate
• Nutrition data is estimated from reference databases (IFCT, USDA, OpenFoodFacts) and AI models
• Always verify nutrition values before making medical or dietary decisions

NutriTrack AI is NOT a medical device and is NOT regulated by any health authority. If you have a medical condition, eating disorder, or are pregnant, consult a qualified healthcare provider before using this app.`;

export const CAMERA_PRIVACY_NOTICE =
  'Photos are resized on-device and sent over HTTPS to our AI detection service to identify foods. Images are not sold or used for ads.';

export const MIC_PRIVACY_NOTICE =
  'Audio clips (up to 15 seconds) are sent over HTTPS to transcribe your meal description (supports Hinglish). Clips are discarded after processing.';

const DISCLAIMER_KEY_PREFIX = 'medical_disclaimer_accepted:';
const NOTICE_KEY_PREFIX = 'privacy_notice_seen:';

export async function hasAcceptedDisclaimer(userId: string): Promise<boolean> {
  if (!userId) return false;
  try {
    return (await AsyncStorage.getItem(`${DISCLAIMER_KEY_PREFIX}${userId}`)) === 'true';
  } catch {
    return false;
  }
}

export async function setDisclaimerAccepted(userId: string): Promise<void> {
  if (!userId) return;
  await AsyncStorage.setItem(`${DISCLAIMER_KEY_PREFIX}${userId}`, 'true');
}

export async function hasSeenPrivacyNotice(kind: 'camera' | 'microphone'): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(`${NOTICE_KEY_PREFIX}${kind}`)) === 'true';
  } catch {
    return false;
  }
}

export async function markPrivacyNoticeSeen(kind: 'camera' | 'microphone'): Promise<void> {
  try {
    await AsyncStorage.setItem(`${NOTICE_KEY_PREFIX}${kind}`, 'true');
  } catch {
    // non-fatal
  }
}
