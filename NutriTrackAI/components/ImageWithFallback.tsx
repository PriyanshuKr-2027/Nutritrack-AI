import React, { useState } from "react";
import { View, Image, ImageProps } from "react-native";
import { Feather } from "@expo/vector-icons";

export function ImageWithFallback(props: ImageProps) {
  const [didError, setDidError] = useState(false);
  const { source, style, className, ...rest } = props;

  const missingUri =
    source &&
    typeof source === "object" &&
    !Array.isArray(source) &&
    "uri" in source &&
    !source.uri;

  if (didError || missingUri) {
    return (
      <View
        className={`bg-zinc-900 items-center justify-center ${className ?? ""}`}
        style={style}
      >
        <Feather name="image" size={24} color="#52525b" />
      </View>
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
