import React, { useState } from 'react';
import {
  Modal,
  View,
  Text,
  ScrollView,
  Pressable,
} from 'react-native';
import { Feather } from '@expo/vector-icons';
import { MEDICAL_DISCLAIMER } from '../lib/compliance';

interface MedicalDisclaimerModalProps {
  visible: boolean;
  onAccept?: () => void;
  onClose?: () => void;
  readOnly?: boolean;
}

export function MedicalDisclaimerModal({
  visible,
  onAccept,
  onClose,
  readOnly = false,
}: MedicalDisclaimerModalProps) {
  const [checked, setChecked] = useState(false);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (readOnly) onClose?.();
      }}
    >
      <View className="flex-1 bg-black/85 items-center justify-center p-6">
        <View className="w-full max-w-md max-h-[85%] bg-zinc-900 border border-zinc-800 rounded-3xl p-6">
          <View className="items-center mb-4">
            <View className="w-14 h-14 rounded-full bg-amber-500/15 border border-amber-500/40 items-center justify-center mb-3">
              <Feather name="shield" size={26} color="#f59e0b" />
            </View>
            <Text className="text-xl font-bold text-white text-center">
              Medical Disclaimer
            </Text>
          </View>

          <ScrollView
            className="mb-5 max-h-72"
            showsVerticalScrollIndicator={true}
          >
            <Text className="text-zinc-300 text-sm leading-6">
              {MEDICAL_DISCLAIMER}
            </Text>
          </ScrollView>

          {readOnly ? (
            <Pressable
              onPress={onClose}
              className="w-full bg-green-500 py-4 rounded-full items-center"
            >
              <Text className="text-black font-bold text-base">Close</Text>
            </Pressable>
          ) : (
            <>
              <Pressable
                onPress={() => setChecked((v) => !v)}
                className="flex-row items-center gap-3 mb-5 py-2"
              >
                <View
                  className={`w-6 h-6 rounded-md border-2 items-center justify-center ${
                    checked
                      ? 'bg-green-500 border-green-500'
                      : 'border-zinc-600 bg-transparent'
                  }`}
                >
                  {checked && <Feather name="check" size={14} color="black" />}
                </View>
                <Text className="text-zinc-200 text-sm flex-1">
                  I understand and accept this disclaimer
                </Text>
              </Pressable>

              <Pressable
                disabled={!checked}
                onPress={() => onAccept?.()}
                className={`w-full py-4 rounded-full items-center ${
                  checked ? 'bg-green-500' : 'bg-zinc-800'
                }`}
              >
                <Text
                  className={`font-bold text-base ${
                    checked ? 'text-black' : 'text-zinc-400'
                  }`}
                >
                  Continue
                </Text>
              </Pressable>
            </>
          )}
        </View>
      </View>
    </Modal>
  );
}
