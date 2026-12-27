import React, { useState } from 'react';
import {
  ActivityIndicator,
  Image,
  ImageStyle,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { ImageViewer } from './ImageViewer';
import { useMediaAccess } from './mediaAccess';
import { colors } from './theme';

type Preview = {
  label: string;
  style: ImageStyle;
  logo?: boolean;
};

function PhotoPreview({
  uri,
  label,
  style,
  logo,
  busy,
  onError,
  retry,
  placeholder,
}: Preview & {
  uri: string;
  busy?: boolean;
  onError: () => void;
  retry: () => void;
  placeholder?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const action = logo ? 'View ' + label : 'Open profile photo';
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          uri ? action : busy ? 'Loading image' : 'Retry image'
        }
        accessibilityHint={label}
        style={[style, s.frame]}
        disabled={busy}
        onPress={uri ? () => setOpen(true) : retry}
      >
        {uri ? (
          <Image
            accessibilityLabel={label}
            source={{ uri }}
            style={style}
            resizeMode={logo ? 'contain' : 'cover'}
            onError={onError}
          />
        ) : busy ? (
          <ActivityIndicator color={colors.primaryDark} />
        ) : (
          placeholder
        )}
        {!busy && (
          <View style={s.badge} accessible={false}>
            {uri ? (
              <>
                <View style={s.lens} />
                <View style={s.handle} />
              </>
            ) : (
              <Text style={s.symbol} allowFontScaling={false}>
                ↻
              </Text>
            )}
          </View>
        )}
      </Pressable>
      {open && (
        <ImageViewer
          uri={uri}
          onError={onError}
          onClose={() => setOpen(false)}
          fallback={
            busy ? (
              <ActivityIndicator color="white" />
            ) : (
              <View style={s.frame}>
                <Text accessibilityRole="alert" style={s.message}>
                  Image unavailable
                </Text>
                <Pressable
                  style={s.retry}
                  accessibilityRole="button"
                  onPress={retry}
                >
                  <Text style={s.message}>Try again</Text>
                </Pressable>
              </View>
            )
          }
        />
      )}
    </>
  );
}

type Remote = Preview & {
  token: string;
  path: string;
  placeholder?: React.ReactNode;
};
function RemotePhoto({ token, path, ...preview }: Remote) {
  const access = useMediaAccess(token, path);
  return (
    <PhotoPreview
      {...preview}
      uri={access.uri}
      busy={access.busy}
      onError={access.failed}
      retry={access.refresh}
    />
  );
}

export function ProfilePhoto({
  path,
  ...props
}: Omit<Remote, 'path'> & { path?: string | null }) {
  if (typeof path !== 'string' || !path.trim()) return <>{props.placeholder}</>;
  // Reset both access and zoom state when the member's photo is replaced.
  return <RemotePhoto key={path} path={path} {...props} />;
}

// The picker preview is local. It must never go through media authorization.
export function SelectedPhoto({
  uri,
  style,
}: {
  uri: string;
  style: ImageStyle;
}) {
  const [failed, setFailed] = useState(false);
  return (
    <PhotoPreview
      label="Selected profile picture"
      uri={failed ? '' : uri}
      style={style}
      onError={() => setFailed(true)}
      retry={() => setFailed(false)}
    />
  );
}

const s = StyleSheet.create({
  frame: { alignItems: 'center', justifyContent: 'center' },
  badge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: colors.primaryDark,
    borderWidth: 1.5,
    borderColor: 'white',
    alignItems: 'center',
    justifyContent: 'center',
  },
  lens: {
    width: 10,
    height: 10,
    borderWidth: 1.6,
    borderRadius: 5,
    borderColor: 'white',
    marginRight: 3,
    marginBottom: 3,
  },
  handle: {
    width: 6,
    height: 2,
    backgroundColor: 'white',
    position: 'absolute',
    bottom: 5,
    right: 3,
    transform: [{ rotate: '45deg' }],
  },
  symbol: { color: 'white', fontSize: 16, lineHeight: 19, fontWeight: '700' },
  message: { color: 'white', fontWeight: '600' },
  retry: {
    backgroundColor: colors.primaryDark,
    paddingHorizontal: 20,
    minHeight: 48,
    justifyContent: 'center',
    borderRadius: 12,
    marginTop: 12,
  },
});
