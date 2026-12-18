import React, { useState } from 'react';
import { Image, ImageProps } from 'react-native';
import { CATEGORY_URI_PREFIX } from '../lib/foodVisuals';
import { FoodCategoryBadge } from './FoodCategoryBadge';

export interface ImageWithFallbackProps extends ImageProps {
  foodName?: string;
}

export function ImageWithFallback(props: ImageWithFallbackProps) {
  const [didError, setDidError] = useState(false);
  const { source, style, className, foodName, ...rest } = props;

  const uri =
    source && typeof source === 'object' && !Array.isArray(source) && 'uri' in source
      ? source.uri
      : undefined;

  const isCategoryUri = typeof uri === 'string' && uri.startsWith(CATEGORY_URI_PREFIX);
  const missingUri =
    source && typeof source === 'object' && !Array.isArray(source) && 'uri' in source && !uri;

  if (didError || missingUri || isCategoryUri) {
    return (
      <FoodCategoryBadge
        name={foodName || uri || ''}
        className={className}
        style={style as any}
      />
    );
  }

  return (
    <Image
      source={source}
      style={style}
      className={className}
      {...rest}
      onError={() => setDidError(true)}
    />
  );
}
