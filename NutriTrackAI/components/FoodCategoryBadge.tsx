import React from 'react';
import { View, StyleProp, ViewStyle } from 'react-native';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { getFoodVisualStyle } from '../lib/foodVisuals';

interface FoodCategoryBadgeProps {
  name?: string;
  size?: number;
  iconSize?: number;
  style?: StyleProp<ViewStyle>;
  className?: string;
}

export function FoodCategoryBadge({
  name = '',
  size,
  iconSize = 24,
  style,
  className = '',
}: FoodCategoryBadgeProps) {
  const visual = getFoodVisualStyle(name);
  return (
    <View
      className={`items-center justify-center ${className}`}
      style={[
        {
          backgroundColor: visual.bgColor,
          borderColor: visual.borderColor,
          borderWidth: 1,
          ...(size ? { width: size, height: size } : {}),
        },
        style,
      ]}
    >
      <MaterialCommunityIcons name={visual.iconName} size={iconSize} color={visual.tint} />
    </View>
  );
}
