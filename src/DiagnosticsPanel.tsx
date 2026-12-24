import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { labels, report } from './diagnostics';
import type { Report } from './diagnostics';
import { Action, s } from './AccountControls';
export function DiagnosticsPanel() {
  const [data, show] = useState<Report>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  async function read(clear = false) {
    setBusy(true);
    setError(false);
    try {
      show(await report(clear));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={s.card}>
      <Text style={s.heading} accessibilityRole="header">
        App diagnostics
      </Text>
      <Text style={s.note}>
        This device stores counts and timings by version and screen. No account
        details, messages or files are included. Nothing is sent automatically.
      </Text>
      {error && (
        <Text accessibilityRole="alert" style={s.note}>
          Could not read diagnostics. Try again.
        </Text>
      )}
      <Action
        label={data ? 'Hide diagnostics' : 'View diagnostics'}
        disabled={busy}
        onPress={() => (data ? show(undefined) : read())}
      />
      {data && (
        <>
          <Text style={s.heading}>ThinkerSocial {data.build}</Text>
          {!data.rows.length && <Text style={s.note}>No events recorded.</Text>}
          {data.rows.map(row => (
            <View key={row.build + '-' + row.route + '-' + row.event}>
              <Text style={s.body}>
                {labels[row.event]} · {row.count}
              </Text>
              <Text style={s.note}>
                {row.build} · {row.route}
                {row.event === 'feed' || row.event === 'network'
                  ? ' · average ' +
                    row.average +
                    ' ms · peak ' +
                    row.peak +
                    ' ms'
                  : ''}
              </Text>
            </View>
          ))}
          <Action
            label="Refresh diagnostics"
            disabled={busy}
            onPress={() => read()}
          />
          <Action
            label="Clear local diagnostics"
            disabled={busy}
            onPress={() => read(true)}
          />
        </>
      )}
    </View>
  );
}
