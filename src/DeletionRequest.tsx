import React, { useState } from 'react';
import { Linking, Text } from 'react-native';
import { Action, openDocument, s } from './AccountControls';
import { PostSheet } from './PostForms';

const inbox = 'privacy@thinkersocial.com';
const subject = 'ThinkerSocial account and data deletion request';
const body =
  'Please delete my ThinkerSocial account and associated personal data. Please let me know how to verify ownership and which records must be retained.';

// The published contact accepts privacy requests. Never infer a deletion from
// a successful mail handoff or include session/account fields in the URI.
export function DeletionRequest() {
  const [open, show] = useState(false);
  const [failed, setFailed] = useState(false);
  async function draft() {
    setFailed(false);
    try {
      await Linking.openURL(
        'mailto:' +
          inbox +
          '?subject=' +
          encodeURIComponent(subject) +
          '&body=' +
          encodeURIComponent(body),
      );
    } catch {
      setFailed(true);
    }
  }
  return (
    <>
      <Action
        label="Request account deletion"
        onPress={() => {
          setFailed(false);
          show(true);
        }}
      />
      {open && (
        <PostSheet
          title="Request account deletion"
          closeLabel="Close deletion request"
          onClose={() => show(false)}
        >
          <Text style={s.body}>
            To request deletion of your ThinkerSocial account and associated
            personal data, email the privacy team from your registered address.
          </Text>
          <Text selectable style={s.heading}>
            {inbox}
          </Text>
          <Text style={s.note}>
            You can review the email before sending it. Opening the draft leaves
            your account unchanged. Never include your password or verification
            codes.
          </Text>
          <Text style={s.note}>
            Ask the privacy team about ownership checks, processing time and any
            records they must retain.
          </Text>
          {failed && (
            <Text accessibilityRole="alert" style={s.note}>
              No email app opened. Copy the address above and send your request
              from your usual email service.
            </Text>
          )}
          <Action label="Open email draft" onPress={draft} />
          <Action
            label="Read privacy policy"
            onPress={() => openDocument('Privacy')}
          />
        </PostSheet>
      )}
    </>
  );
}
