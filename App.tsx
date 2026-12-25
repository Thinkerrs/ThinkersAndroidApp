import { WindowRows, useKeepRow } from './src/WindowRows';
import { useWindowDimensions, Keyboard } from 'react-native';
import { total as inboxTotal } from './src/inboxAlerts';
import { useDiagnosticScreen, measure } from './src/diagnostics';
import type { Socket } from 'socket.io-client';
import { Contact, Notification, notificationPost } from './src/api';
import {
  InboxProvider,
  useInboxState,
  Badge,
  ForegroundNotice,
} from './src/LiveInbox';
import { runStyle, scriptText } from './src/PostFields';
import { postRuns } from './src/postFormatting';
import { ChatTools, Formatted } from './src/ChatTools';
import { sharedProfile } from './src/chatModel';
import { ProfileActions } from './src/ProfileActions';
import React, { useCallback, useEffect, useState, useRef } from 'react';
import {
  Alert,
  BackHandler,
  RefreshControl,
  ActivityIndicator,
  KeyboardAvoidingView,
  Image,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { PostAttachment, PostFile } from './src/PostAttachment';
import { ProfileFields } from './src/ProfileFields';
import { choosePhoto } from './src/profileAssets';
import { CreateScreen } from './src/CreateScreen';
import { colors, roleCopy, Role } from './src/theme';
import { FeedTab, Screen } from './src/types';
import { Session, login, acceptTerms, declineTerms } from './src/auth';
import { Registration, Recovery } from './src/Registration';
import { HelpScreen, SettingsScreen } from './src/SettingsScreen';
import {
  Action,
  Input,
  ErrorNote,
  openDocument,
  s as accountStyles,
} from './src/AccountControls';
import {
  getPosts,
  searchPosts,
  PageInfo,
  getConnections,
  getUserTags,
  Member,
  ListAction,
  UserTag,
  getSavedPosts,
  RemotePost,
  searchUsers,
  getNotifications,
  getStats,
  getUserDetail,
  getProfileTab,
  uploadProfileImage,
  Compliment,
  toggleFollow,
  getFollowStatus,
} from './src/api';
import { Editor, ReportForm, Submit, useSubmission } from './src/PostForms';
import {
  ActionUsers,
  TagPeople,
  TagReadStatus,
  publicName,
} from './src/PostPeople';
import { ApiError, mediaUrl } from './src/config';
import {
  OwnerActions,
  PostSession,
  useDeletions,
  usePostList,
  useVisiblePosts,
} from './src/PostManagement';
import { useProfileEditor } from './src/useProfileEditor';
import { More, useRoutePages } from './src/usePages';
import {
  contentKey,
  DiscoveryTabs,
  initialFilters,
  matchesContent,
  PostFilters,
  sections,
} from './src/Discovery';
import { useMessageThreads } from './src/useMessageThreads';
import { readFeedPage, FeedCursor, postOwnerId } from './src/feed';
import {
  activityFor,
  useActivity,
  usePostChanges,
  useConnectionVersion,
} from './src/postActivity';
import { useCompliments } from './src/useCompliments';
import { useAccount } from './src/useAccount';
import {
  useNavigation,
  RouteProvider,
  RouteScroll,
  useExitGuard,
  useRouteState,
} from './src/navigation';
import {
  useResource,
  RequestState,
  problemFor,
  Problem,
} from './src/RequestState';

type AuthMode = 'login' | 'register' | 'recover';

const roles: Role[] = ['Socializer', 'Researcher', 'Investor'];

type CardPost = {
  postId?: string;
  ownerId?: string;
  originalPostId?: string;
  title: string;
  content: string;
  name: string;
  role: Role;
  time: string;
  type: 'Text' | 'Video' | 'Blog';
  postLabel: string;
  contentType?: string;
  media?: PostFile;
  profilePicture?: string | null;
  visibility?: string;
  originalOwnerId?: string;
  originalName?: string;
  originalRole?: Role;
  originalProfilePicture?: string | null;
  salutes: number;
  hates: number;
  compliments: number;
  spreads: number;
  saves: number;
  tags: number;
  saluted: boolean;
  hated: boolean;
  spread: boolean;
  saved: boolean;
};

const menuItems: Array<{ screen: Screen; label: string; icon: string }> = [
  { screen: 'home', label: 'Home', icon: '⌂' },
  { screen: 'search', label: 'Search', icon: '⌕' },
  { screen: 'blog', label: sections.blog.title, icon: '▤' },
  { screen: 'video', label: sections.video.title, icon: '▶' },
  { screen: 'media', label: sections.media.title, icon: '◉' },
  { screen: 'messages', label: 'Messages', icon: '✉' },
  { screen: 'notifications', label: 'Notifications', icon: '♧' },
  { screen: 'profile', label: 'Profile', icon: '◯' },
  { screen: 'settings', label: 'Settings', icon: '⚙' },
  { screen: 'help', label: 'Help', icon: '?' },
];

function AppContent() {
  const { connection, account, retry, signOut, signedIn, checkFailed } =
    useAccount();

  useDiagnosticScreen(account.kind === 'active' ? undefined : 'login');
  if (account.kind === 'pending') return <LoadingScreen />;
  if (account.kind === 'blocked') {
    const message = {
      offline: 'Unable to connect. Check your internet connection and retry.',
      unavailable: 'We couldn’t verify your session. Please try again.',
      device:
        'Unable to access protected storage. Unlock your device and retry.',
      clear: 'Unable to clear your saved login. Unlock your device and retry.',
    }[account.reason];
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.loadingScreen}>
          <Text style={styles.brand}>ThinkerSocial</Text>
          <Text accessibilityRole="alert" style={styles.mutedText}>
            {message}
          </Text>
          <Pressable
            style={styles.primaryButton}
            onPress={retry}
            accessibilityRole="button"
          >
            <Text style={styles.primaryButtonText}>Retry</Text>
          </Pressable>
          {account.reason !== 'clear' && (
            <Pressable
              style={styles.secondaryButton}
              onPress={signOut}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryButtonText}>Sign out</Text>
            </Pressable>
          )}
        </View>
      </SafeAreaView>
    );
  }
  if (account.kind === 'login')
    return <AuthScreen expired={account.expired} onComplete={signedIn} />;
  return (
    <SignedIn
      socket={connection}
      key={account.session.userId}
      session={account.session}
      signOut={signOut}
      checkFailed={checkFailed}
      retry={retry}
    />
  );
}

function roleOf(value?: string): Role {
  return (
    roles.find(role => role.toLowerCase() === value?.toLowerCase()) ||
    'Socializer'
  );
}
async function memberDetail(token: string, id: string, viewer: string) {
  const data = (await getUserDetail(token, id, viewer)).user;
  if (
    !data ||
    (data._id && data._id !== id) ||
    (data.user_id && data.user_id !== id)
  )
    throw new Error('Member details unavailable.');
  return data;
}
function useIdentity(session: Session) {
  const detail = useResource(session.userId, () =>
    memberDetail(session.token, session.userId, session.userId),
  );
  const [updated, setPicture] = useState<string>();
  return {
    id: session.userId,
    role: session.role,
    detail,
    picture: updated || detail.data?.profilePicture || session.profilePicture,
    setPicture,
  };
}
const Identity = React.createContext<ReturnType<typeof useIdentity> | null>(
  null,
);
function useSelf() {
  const value = React.useContext(Identity);
  if (!value) throw new Error('Signed-in account required');
  return value;
}
function SignedIn({
  socket,
  session,
  signOut,
  checkFailed,
  retry,
}: {
  socket?: Socket;
  session: Session;
  signOut: () => void;
  checkFailed: boolean;
  retry: () => void;
}) {
  const { current, navigate, back, pop, canGoBack, drawerOpen, setDrawerOpen } =
    useNavigation();
  const { screen, userId, section } = current;
  useDiagnosticScreen(screen);
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener('keyboardDidShow', () => setTyping(true));
    const hide = Keyboard.addListener('keyboardDidHide', () =>
      setTyping(false),
    );
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  const identity = useIdentity(session);
  const { picture } = identity;
  const [feedVersion, setFeedVersion] = useState(0);
  return (
    <InboxProvider
      token={session.token}
      userId={session.userId}
      screen={screen}
      go={navigate}
      socket={socket}
    >
      <Identity.Provider value={identity}>
        <SafeAreaView
          edges={typing ? ['top', 'left', 'right'] : undefined}
          style={styles.safeArea}
        >
          <View style={styles.appRoot}>
            <View
              style={styles.flex}
              importantForAccessibility={
                drawerOpen ? 'no-hide-descendants' : 'auto'
              }
              accessibilityElementsHidden={drawerOpen}
            >
              {!(typing && screen === 'messages') && (
                <Header
                  role={session.role}
                  onBack={canGoBack ? back : undefined}
                  onMenu={() => setDrawerOpen(true)}
                  onSearch={() => navigate('search')}
                  onNotifications={() => navigate('notifications')}
                />
              )}
              <ForegroundNotice />
              {checkFailed && (
                <Pressable
                  accessibilityRole="button"
                  onPress={retry}
                  style={styles.infoBox}
                >
                  <Text style={styles.infoText}>
                    Session check unavailable. Tap to retry.
                  </Text>
                </Pressable>
              )}
              <View style={styles.content}>
                <PostSession>
                  <RouteProvider key={current.id} value={current}>
                    <MainScreen
                      screen={screen}
                      role={session.role}
                      username={session.username}
                      session={{ ...session, profilePicture: picture }}
                      contact={current.contact}
                      profileUserId={userId}
                      profilePostsUserId={userId}
                      profileCollection={section}
                      feedVersion={feedVersion}
                      onPublish={() => setFeedVersion(n => n + 1)}
                      onDone={pop}
                      onNavigate={navigate}
                      onOpenProfile={id =>
                        navigate(
                          'profile',
                          id === session.userId ? undefined : id,
                        )
                      }
                      onOpenProfilePosts={id => navigate('profilePosts', id)}
                      onOpenProfileCollection={(id, label) =>
                        navigate('profileCollection', id, label)
                      }
                    />
                  </RouteProvider>
                </PostSession>
              </View>
              {!typing && <BottomNav screen={screen} onNavigate={navigate} />}
            </View>
            {drawerOpen && (
              <Drawer
                onSelf={() => navigate('profile')}
                role={session.role}
                profilePicture={picture}
                selected={screen}
                onClose={() => setDrawerOpen(false)}
                onNavigate={navigate}
                onLogout={signOut}
              />
            )}
          </View>
        </SafeAreaView>
      </Identity.Provider>
    </InboxProvider>
  );
}

function LoadingScreen() {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.loadingScreen}>
        <Image
          source={require('./assets/ThinkersLogo.jpg')}
          style={styles.logoImage}
          resizeMode="contain"
          accessibilityLabel="Thinkers logo"
        />
        <Text style={styles.brand}>ThinkerSocial</Text>
        <ActivityIndicator
          color={colors.primary}
          style={styles.loadingIndicator}
        />
        <Text style={styles.mutedText}>Restoring your secure session…</Text>
      </View>
    </SafeAreaView>
  );
}

function AuthScreen({
  expired,
  onComplete,
}: {
  expired?: boolean;
  onComplete: (session: Session) => void;
}) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState<Session>();
  const [notice, setNotice] = useState('');
  const task = useSubmission();
  const { busy, run, clear, error } = task;
  const back = useCallback(() => {
    if (!pending && mode === 'login') return false;
    if (busy) return true;
    if (pending) {
      declineTerms(pending);
      setPending(undefined);
    }
    clear();
    setPassword('');
    setNotice('');
    setMode('login');
    return true;
  }, [pending, mode, busy, clear]);
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', back);
    return () => listener.remove();
  }, [back]);
  function go(next: AuthMode) {
    clear();
    setNotice('');
    setPassword('');
    setMode(next);
  }
  function done(name: string, message: string) {
    setIdentifier(name);
    setNotice(message);
    setMode('login');
    setPassword('');
  }
  function submit() {
    if (!identifier.trim() || !password.trim()) {
      Alert.alert(
        'Missing details',
        'Enter your email or username and password.',
      );
      return;
    }
    run(async () => {
      setNotice('');
      const result = await login(identifier.trim(), password);
      setPassword('');
      if ('pendingTerms' in result) setPending(result.pendingTerms);
      else onComplete(result);
    });
  }
  function approve() {
    if (!pending) return;
    run(async () => {
      try {
        onComplete(await acceptTerms(pending));
      } catch (reason) {
        if (reason instanceof ApiError && reason.status === 401) {
          setPending(undefined);
          throw Error('Your session has expired. Please sign in again.');
        }
        throw reason;
      }
    });
  }
  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.authRoot}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          key={pending ? 'terms' : mode}
          contentContainerStyle={styles.authScroll}
          keyboardShouldPersistTaps="handled"
        >
          <Image
            source={require('./assets/ThinkersLogo.jpg')}
            style={styles.logoImage}
            resizeMode="contain"
            accessibilityLabel="Thinkers logo"
          />
          <Text style={styles.brand}>Thinkers</Text>
          <Text style={styles.authWelcome}>
            Welcome to the world of Thinkers
          </Text>
          {expired && !pending && mode === 'login' && !notice && !error && (
            <Text style={styles.infoText} accessibilityRole="alert">
              Your session has expired. Please sign in again.
            </Text>
          )}
          <View style={styles.authCard}>
            {pending ? (
              <>
                <Text style={styles.title}>Updated terms</Text>
                <Text style={accountStyles.note}>
                  Review the current Terms &amp; Conditions before continuing.
                  Declining returns you to sign-in.
                </Text>
                <Action
                  label="Read Terms & Conditions"
                  onPress={() => openDocument('Terms & Conditions')}
                />
                <ErrorNote message={error} />
                <Submit
                  label="Accept and continue"
                  busy={busy}
                  onPress={approve}
                />
                <Action
                  label="Decline and sign out"
                  disabled={busy}
                  onPress={back}
                />
              </>
            ) : mode === 'register' ? (
              <>
                <Registration task={task} done={done} />
                <Action
                  label="Already have an account? Login"
                  disabled={busy}
                  onPress={back}
                />
              </>
            ) : mode === 'recover' ? (
              <>
                <Recovery task={task} done={done} initialName={identifier} />
                <Action label="Back to login" disabled={busy} onPress={back} />
              </>
            ) : (
              <>
                <Text style={styles.title}>Login</Text>
                {!!notice && (
                  <Text
                    accessibilityLiveRegion="polite"
                    style={accountStyles.success}
                  >
                    {notice}
                  </Text>
                )}
                <Input
                  label="Email or username"
                  value={identifier}
                  onChangeText={value => {
                    clear();
                    setIdentifier(value);
                  }}
                  placeholder="Enter email or username"
                  editable={!busy}
                  autoComplete="username"
                />
                <Input
                  label="Password"
                  value={password}
                  onChangeText={value => {
                    clear();
                    setPassword(value);
                  }}
                  placeholder="Enter password"
                  secureTextEntry
                  editable={!busy}
                  autoComplete="current-password"
                />
                <ErrorNote message={error} />
                <Pressable
                  style={[styles.primaryButton, busy && styles.buttonDisabled]}
                  accessibilityRole="button"
                  accessibilityLabel="Login"
                  onPress={submit}
                  disabled={busy}
                >
                  {busy ? (
                    <ActivityIndicator color="#FFFFFF" />
                  ) : (
                    <Text style={styles.primaryButtonText}>Login</Text>
                  )}
                </Pressable>
                <Action
                  label="Forgot password?"
                  disabled={busy}
                  onPress={() => go('recover')}
                />
                <Action
                  label="Create a new account"
                  disabled={busy}
                  onPress={() => go('register')}
                />
              </>
            )}
          </View>
          <View style={accountStyles.footer}>
            {(['Terms & Conditions', 'Privacy', 'Help'] as const).map(
              (name, index) => (
                <React.Fragment key={name}>
                  {index > 0 && (
                    <Text style={accountStyles.footerText}>{'  ·  '}</Text>
                  )}
                  <Pressable
                    accessibilityRole="link"
                    accessibilityLabel={name}
                    onPress={() => openDocument(name)}
                    style={accountStyles.action}
                  >
                    <Text style={accountStyles.footerText}>{name}</Text>
                  </Pressable>
                </React.Fragment>
              ),
            )}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Header({
  onBack,
  role,
  onMenu,
  onSearch,
  onNotifications,
}: {
  onBack?: () => void;
  role: Role;
  onMenu: () => void;
  onSearch: () => void;
  onNotifications: () => void;
}) {
  return (
    <View style={styles.header}>
      <View style={styles.headerActions}>
        {onBack && (
          <Pressable
            style={styles.headerTarget}
            onPress={onBack}
            accessibilityLabel="Go back"
            accessibilityRole="button"
          >
            <Text style={styles.headerIcon}>←</Text>
          </Pressable>
        )}
        <Pressable
          onPress={onMenu}
          style={styles.headerTarget}
          accessibilityRole="button"
          accessibilityLabel="Open menu"
        >
          <Text style={styles.headerIcon}>☰</Text>
        </Pressable>
      </View>
      <View style={styles.headerTitle}>
        <Text style={styles.headerBrand} numberOfLines={1} adjustsFontSizeToFit>
          Thinkers
        </Text>
        <Text numberOfLines={1} adjustsFontSizeToFit style={styles.headerRole}>
          {role}
        </Text>
      </View>
      <View style={styles.headerActions}>
        <Pressable
          onPress={onSearch}
          style={styles.headerTarget}
          accessibilityRole="button"
          accessibilityLabel="Search"
        >
          <Text style={styles.headerIcon}>⌕</Text>
        </Pressable>
        <Pressable
          onPress={onNotifications}
          style={styles.headerTarget}
          accessibilityRole="button"
          accessibilityLabel="Notifications"
        >
          <Text style={styles.headerIcon}>♧</Text>
          <Badge />
        </Pressable>
      </View>
    </View>
  );
}

function MainScreen({
  contact,
  feedVersion,
  onPublish,
  onDone,
  screen,
  role,
  username,
  session,
  profileUserId,
  profilePostsUserId,
  profileCollection,
  onNavigate,
  onOpenProfile,
  onOpenProfilePosts,
  onOpenProfileCollection,
}: {
  contact?: Contact;
  feedVersion: number;
  onPublish: () => void;
  onDone: () => void;
  screen: Screen;
  role: Role;
  username: string;
  session: Session;
  profileUserId?: string;
  profilePostsUserId?: string;
  profileCollection?: string;
  onNavigate: (screen: Screen) => void;
  onOpenProfile: (id: string) => void;
  onOpenProfilePosts: (id: string) => void;
  onOpenProfileCollection: (id: string, section: string) => void;
}) {
  switch (screen) {
    case 'search':
      return (
        <SearchScreen
          viewerId={session.userId}
          role={role}
          token={session.token}
          onOpenProfile={onOpenProfile}
        />
      );
    case 'create':
      return (
        <CreateScreen
          onPublish={onPublish}
          token={session.token}
          userId={session.userId}
        />
      );
    case 'post':
      return (
        <PostListScreen
          token={session.token}
          userId={session.userId}
          onOpenProfile={onOpenProfile}
          title="Post"
          listKey={'post/' + profileUserId}
          load={async () => ({
            posts: [await notificationPost(session.token, profileUserId!)],
          })}
          emptyTitle="Post unavailable"
          hint="This post may be private or removed."
        />
      );
    case 'messages':
      return (
        <LiveMessagesScreen
          target={
            contact || (profileUserId ? { id: profileUserId } : undefined)
          }
          share={profileCollection}
          onOpenProfile={onOpenProfile}
          key={session.userId}
          token={session.token}
          userId={session.userId}
        />
      );
    case 'notifications':
      return (
        <LiveNotificationsScreen
          onOpenProfile={onOpenProfile}
          token={session.token}
          userId={session.userId}
        />
      );
    case 'profile':
      return (
        <LiveProfileScreen
          onPublish={onPublish}
          role={role}
          username={username}
          token={session.token}
          userId={profileUserId || session.userId}
          ownUserId={session.userId}
          onNavigate={onNavigate}
          onOpenProfilePosts={onOpenProfilePosts}
          onOpenProfileCollection={onOpenProfileCollection}
        />
      );
    case 'profilePosts':
      return (
        <ProfilePostsScreen
          token={session.token}
          viewerId={session.userId}
          profileUserId={profilePostsUserId || session.userId}
          onOpenProfile={onOpenProfile}
        />
      );
    case 'profileCollection':
      return (
        <ProfileCollectionScreen
          onOpenProfile={onOpenProfile}
          token={session.token}
          viewerId={session.userId}
          profileUserId={profilePostsUserId || session.userId}
          section={profileCollection || 'Posts'}
        />
      );
    case 'profileEdit':
      return (
        <EditRoleProfileScreen
          key={session.userId}
          token={session.token}
          userId={session.userId}
          role={session.role}
          onDone={onDone}
        />
      );
    case 'video':
    case 'media':
    case 'blog':
      return (
        <DiscoveryScreen
          section={screen}
          onOpenProfile={onOpenProfile}
          token={session.token}
          userId={session.userId}
        />
      );
    case 'settings':
      return <SettingsScreen session={session} />;
    case 'help':
      return <HelpScreen token={session.token} />;
    default:
      return (
        <HomeScreen
          feedVersion={feedVersion}
          role={role}
          token={session.token}
          userId={session.userId}
          profilePicture={session.profilePicture}
          onCreate={() => onNavigate('create')}
          onOpenProfile={onOpenProfile}
        />
      );
  }
}

function HomeScreen({
  feedVersion,
  role,
  token,
  userId,
  profilePicture,
  onCreate,
  onOpenProfile,
}: {
  feedVersion: number;
  role: Role;
  token: string;
  userId: string;
  profilePicture?: string | null;
  onCreate: () => void;
  onOpenProfile: (id: string) => void;
}) {
  const [tab, setTab] = useRouteState<FeedTab>('filter', 'Global');
  const [posts, setPosts] = usePostList<CardPost>();
  const [page, setPage] = useRouteState('page', 0);
  const [hasMore, setHasMore] = useRouteState('more', false);
  const [version, setVersion] = useRouteState('version', '');
  const activity = useActivity();
  const connectionVersion = useConnectionVersion();
  const sourceVersion =
    feedVersion + '/' + (tab === 'Global' ? 0 : connectionVersion);
  const { ids: deleted } = useDeletions();
  const [cursor, setCursor] = useRouteState<FeedCursor | undefined>(
    'cursor',
    undefined,
  );
  const [loading, setLoading] = useState(page === 0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<{
    problem: Problem;
    page: number;
    append: boolean;
  }>();
  const generation = useRef(0);
  const cancelLoad = useCallback(() => {
    generation.current++;
  }, []);
  useEffect(() => cancelLoad, [cancelLoad]);
  const loadPage = useCallback(
    async (requestedPage: number, append: boolean) => {
      const id = ++generation.current;
      setLoadingMore(append);
      setLoading(!append);
      setError(undefined);
      try {
        const started = activity.startRead();
        const response = await measure('feed', () =>
          readFeedPage(
            token,
            userId,
            tab,
            append ? cursor : undefined,
            deleted,
            () => id === generation.current,
          ),
        );
        if (!response || id !== generation.current) return;
        const cards = response.posts.map(post => toPostCard(post, userId));
        if (id !== generation.current) return;
        activity.accept(response.fresh, userId, started);
        setCursor(response.cursor);
        setPosts(current =>
          append
            ? [
                ...current,
                ...cards.filter(
                  card =>
                    !card.postId ||
                    !current.some(existing => existing.postId === card.postId),
                ),
              ]
            : cards,
        );
        setPage(requestedPage);
        setVersion(sourceVersion);
        setHasMore(response.hasMore);
      } catch (failure) {
        if (id !== generation.current) return;
        const problem = problemFor(failure);
        if (problem === 'private' || problem === 'expired') {
          setPosts([]);
          setHasMore(false);
        }
        setError({ problem, page: requestedPage, append });
      } finally {
        if (id === generation.current) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [
      token,
      userId,
      tab,
      setPosts,
      setPage,
      setVersion,
      setHasMore,
      activity,
      deleted,
      cursor,
      setCursor,
      sourceVersion,
    ],
  );

  useEffect(() => {
    if (page === 0 || version !== sourceVersion) loadPage(1, false);
  }, [loadPage, page, version, sourceVersion]);
  const switchFilter = (next: FeedTab) => {
    if (tab === next) return;
    cancelLoad();
    setCursor(undefined);
    setPosts([]);
    setHasMore(false);
    setPage(0);
    setLoading(true);
    setError(undefined);
    setTab(next);
  };
  return (
    <RouteScroll
      contentContainerStyle={styles.screenPad}
      showsVerticalScrollIndicator={false}
      refreshControl={
        <RefreshControl
          refreshing={loading && page > 0}
          onRefresh={() => loadPage(1, false)}
        />
      }
    >
      <View style={styles.greetingRow}>
        <View style={styles.greetingCopy}>
          <Text style={styles.eyebrow}>GOOD MORNING</Text>
          <Text style={styles.screenHeading}>Your Thinkers feed</Text>
        </View>
        <View
          style={[
            styles.roleBadge,
            { backgroundColor: `${colors.roles[role]}22` },
          ]}
        >
          <Text style={[styles.roleBadgeText, { color: colors.roles[role] }]}>
            {role}
          </Text>
        </View>
      </View>
      <Pressable style={styles.createPrompt} onPress={onCreate}>
        <Avatar name="You" role={role} profilePicture={profilePicture} />
        <Text style={styles.promptText}>
          Spread an idea, update, or discovery...
        </Text>
        <Text style={styles.addText}>＋</Text>
      </Pressable>
      <View style={styles.tabRow}>
        {(['Global', 'Friends', 'Following', 'Followers'] as FeedTab[]).map(
          item => (
            <Pressable
              key={item}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === item }}
              onPress={() => switchFilter(item)}
              style={[styles.feedTab, tab === item && styles.feedTabActive]}
            >
              <Text
                style={[
                  styles.feedTabText,
                  tab === item && styles.feedTabTextActive,
                ]}
              >
                {item}
              </Text>
            </Pressable>
          ),
        )}
      </View>
      <Text style={styles.sectionHint}>
        {tab === 'Global'
          ? 'Curated community content, including posts you have spread.'
          : tab + ' posts from your live connections'}
      </Text>
      {loading && !page && (
        <RequestState
          state={{ loading: true, retry: () => loadPage(1, false) }}
          subject="posts"
        />
      )}
      {!loading && !error && !hasMore && posts.length === 0 ? (
        <View style={styles.emptyState}>
          <Text style={styles.emptyTitle}>
            No {tab === 'Global' ? 'live' : tab.toLowerCase()} posts
          </Text>
          <Text style={styles.mutedText}>
            {tab === 'Global'
              ? 'Posts from the Thinkers API will appear here.'
              : `No posts were found from your ${tab.toLowerCase()}.`}
          </Text>
        </View>
      ) : null}
      <WindowRows
        rows={posts}
        rowKey={(post, index) => post.postId || String(index)}
        render={(post, index) => (
          <PostCard
            key={post.postId || `${post.name}-${index}`}
            post={post}
            token={token}
            userId={userId}
            onOpenProfile={onOpenProfile}
            onChanged={() => {
              if (page === 1) loadPage(1, false);
            }}
            onUpdate={
              post.postId
                ? change =>
                    setPosts(items =>
                      items.map(item =>
                        item.postId === post.postId ? change(item) : item,
                      ),
                    )
                : undefined
            }
          />
        )}
      />
      {error && (
        <RequestState
          state={{
            loading: false,
            problem: error.problem,
            retry: () => loadPage(error.page, error.append),
          }}
          subject="posts"
        />
      )}
      {!loading && !error && hasMore ? (
        <Pressable
          accessibilityRole="button"
          style={styles.loadMoreButton}
          onPress={() => loadPage(page + 1, true)}
          disabled={loadingMore}
        >
          <Text style={styles.loadMoreText}>
            {loadingMore ? 'Loading…' : 'Load more'}
          </Text>
        </Pressable>
      ) : null}
    </RouteScroll>
  );
}

function postTypeLabel(post: RemotePost): string {
  if (post.type) return post.type;
  if (post.contentType === 'picture') return 'Photo';
  if (post.contentType === 'audio') return 'Audio';
  if (post.contentType === 'video') return 'Video';
  return 'Post';
}

function formatPostDate(value?: string): string {
  if (!value) return 'Date unavailable';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function LinkedPostText({
  text,
  title,
  formatted,
}: {
  formatted?: boolean;
  text: string;
  title?: boolean;
}) {
  const { go, userId } = useInboxState();
  const [expanded, setExpanded] = useState(false);
  const runs = React.useMemo(
    () => postRuns(text, formatted ? 'plain' : 'post'),
    [text, formatted],
  );
  const length = runs.reduce((n, run) => n + run.text.length, 0);
  const collapsed = !expanded && length > 280;
  let remaining = collapsed ? 280 : length;
  const pieces: React.ReactNode[] = [];
  for (const [index, run] of runs.entries()) {
    if (remaining <= 0) break;
    let visible = run.text.slice(0, remaining);
    if (visible.length < run.text.length && /[\uD800-\uDBFF]$/.test(visible))
      visible = visible.slice(0, -1);
    remaining -= run.text.length;
    if (!run.url) {
      if (formatted) pieces.push(<Formatted key={index} value={visible} />);
      else if (!run.marks.length) pieces.push(visible);
      else
        pieces.push(
          <Text key={index} style={runStyle(run.marks)}>
            {scriptText(visible, run.marks)}
          </Text>,
        );
      continue;
    }
    // Keep the full URL even when only part of the label is visible.
    const url = run.url;
    const href = /^https?:\/\//i.test(url) ? url : 'https://' + url;
    const profile = sharedProfile(href);
    pieces.push(
      <Text
        key={index}
        accessibilityRole="link"
        accessibilityLabel={profile ? 'View shared profile' : url}
        style={[styles.postLink, runStyle(run.marks)]}
        onPress={() =>
          profile
            ? go('profile', profile === userId ? undefined : profile)
            : Linking.openURL(href).catch(() =>
                Alert.alert(
                  'Unable to open link',
                  'Check the address and try again.',
                ),
              )
        }
      >
        {profile ? 'View shared profile' : visible}
      </Text>,
    );
  }
  return (
    <View>
      <Text style={title ? styles.postTitle : styles.postText}>
        {pieces}
        {collapsed ? '…' : ''}
      </Text>
      {length > 280 && (
        <Pressable
          accessibilityRole="button"
          style={styles.moreTarget}
          accessibilityState={{ expanded }}
          onPress={() => setExpanded(open => !open)}
        >
          <Text style={styles.readMore}>
            {expanded ? 'Read Less' : 'Read More'}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

function toPostCard(post: RemotePost, viewer: string): CardPost {
  const original = post.original_user?.original_user;
  return {
    postId: post._id || post.post_id,
    ownerId: postOwnerId(post),
    name: publicName({
      fullName: post.fullName || post.user?.fullName,
      username: post.username || post.user?.username,
    }),
    role: roleOf(
      post.role || post.user_role || post.user?.role || post.user?.user_role,
    ),
    profilePicture: post.profilePicture || post.user?.profilePicture,
    originalPostId: original?.post_id,
    originalOwnerId: original?.user_id,
    originalName: original ? publicName(original) : undefined,
    originalRole: roleOf(original?.user_role || original?.role),
    originalProfilePicture: original?.profilePicture,
    time: formatPostDate(
      post.createdAt ||
        post.CreatedTimeStamp ||
        post.created_at ||
        post.updated_at,
    ),
    title: post.title || '',
    content: post.content ?? post.text ?? '',
    type:
      post.type === 'Video' ? 'Video' : post.type === 'Blog' ? 'Blog' : 'Text',
    postLabel: postTypeLabel(post),
    contentType: post.contentType,
    media: post.metadata?.media,
    visibility: post.visibility,
    ...activityFor(post, viewer),
    spreads: post.numSpread || 0,
    saves: post.numSaved || 0,
    tags: post.numTags || 0,
    spread: !!post.isSpread,
    saved: !!post.isSaved,
  };
}

function renderPerson(person: Member) {
  const name = publicName(person);
  const role = roleOf(person.user_role || person.role);
  return (
    <View style={styles.actionUserRow}>
      <Avatar
        name={name}
        memberId={person.user_id || person._id}
        role={role}
        profilePicture={person.profilePicture}
      />
      <View style={styles.flex}>
        <Text style={styles.postName}>{name}</Text>
        <RoleText role={role} />
      </View>
    </View>
  );
}

// Profile attribution is independent of the post ID used by the menu.
function PostAuthor({
  post,
  token,
  viewer,
  onOpenProfile,
}: {
  post: CardPost;
  token: string;
  viewer: string;
  onOpenProfile?: OpenProfile;
}) {
  const copy = !!(post.originalPostId || post.originalOwnerId);
  const id = copy ? post.originalOwnerId : post.ownerId;
  const request = useResource(
    id || '',
    async () => {
      const detail = await getUserDetail(token, id!, viewer);
      const actual = detail.user?._id || detail.user?.user_id;
      return actual && actual !== id ? undefined : detail.user;
    },
    0,
    !!(copy && id && !post.originalProfilePicture),
  );
  const detail = copy ? request.data : undefined;
  const name = copy
    ? post.originalName && post.originalName !== 'Thinkers member'
      ? post.originalName
      : publicName(detail || {})
    : post.name;
  const role = copy
    ? roleOf(detail?.user_role || detail?.role || post.originalRole)
    : post.role;
  const picture = copy
    ? post.originalProfilePicture || detail?.profilePicture
    : post.profilePicture;
  return (
    <Pressable
      style={[styles.postHeader, styles.postHeaderAuthor]}
      accessibilityRole="button"
      disabled={!id || !onOpenProfile}
      accessibilityLabel={'View profile of ' + name}
      onPress={() => id && onOpenProfile?.(id)}
    >
      <Avatar name={name} memberId={id} role={role} profilePicture={picture} />
      <View style={styles.flex}>
        <Text style={styles.postName}>{name}</Text>
        <Text style={[styles.postMeta, { color: colors.roles[role] }]}>
          {copy ? 'Original author' : 'Posted ' + post.time} ·{' '}
          {roleInitial(role)} {role}
        </Text>
        <Text style={styles.postTypeLabel}>{post.postLabel}</Text>
      </View>
    </Pressable>
  );
}

function PostAction({
  label,
  count,
  selected,
  busy,
  color,
  onPress,
  onCount,
  listLabel,
}: {
  label: string;
  count: number;
  selected?: boolean;
  busy?: boolean;
  color?: string;
  onPress: () => void;
  onCount?: () => void;
  listLabel?: string;
}) {
  return (
    <View style={styles.postAction}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected, busy: !!busy, disabled: !!busy }}
        disabled={busy}
        accessibilityLabel={label + ' ' + count}
        style={styles.actionLabel}
        onPress={onPress}
      >
        <Text
          style={[
            styles.action,
            selected && { color: color || colors.primaryDark },
          ]}
        >
          {label}
        </Text>
      </Pressable>
      {onCount ? (
        <Pressable
          style={styles.countTarget}
          accessibilityRole="button"
          accessibilityLabel={listLabel + ' (' + count + ')'}
          onPress={onCount}
        >
          <Text style={styles.actionCount}>{count}</Text>
        </Pressable>
      ) : (
        <Text style={styles.action}>{count}</Text>
      )}
    </View>
  );
}

function PostCard({
  onUpdate,
  post,
  token,
  userId,
  onOpenProfile,
  onChanged,
}: {
  onUpdate?: (change: (current: CardPost) => CardPost) => void;
  post: CardPost;
  token: string;
  userId: string;
  onOpenProfile?: (id: string) => void;
  onChanged?: () => void;
}) {
  const [local, updateLocal] = useState(post);
  const activity = useActivity();
  const updates = usePostChanges(post.postId || '');
  const sourceId = post.originalPostId || post.postId || '';
  const source = usePostChanges(sourceId);
  const base = onUpdate ? post : local;
  const state = {
    ...base,
    ...updates,
    spread: source?.spread ?? base.spread,
    spreads: source?.spreads ?? base.spreads,
    title: source?.title ?? base.title,
    content: source?.content ?? base.content,
  };
  const { remove } = useDeletions();
  const copy = !!(state.originalOwnerId || state.originalPostId);
  const setState: (change: (current: CardPost) => CardPost) => void =
    onUpdate || updateLocal;
  const [panel, setPanel] = useState<ListAction | 'edit' | 'report' | 'tags'>();
  const [menuOpen, setMenuOpen] = useState(false);
  const [managing, setManaging] = useState(false);
  function openPanel(value: NonNullable<typeof panel>) {
    setMenuOpen(false);
    setPanel(value);
  }
  const closePanel = () => setPanel(undefined);
  const [commentOpen, setCommentOpen] = useState(false);
  useKeepRow(!!panel || managing || commentOpen || menuOpen);
  const act = async (kind: 'salute' | 'hate' | 'save' | 'spread') => {
    if (!state.postId) {
      Alert.alert('Unavailable', 'This post cannot be actioned right now.');
      return;
    }
    try {
      if (kind === 'salute' || kind === 'hate') {
        await activity.react(token, userId, state.postId, state, kind);
        return;
      }
      if (kind === 'save') {
        await activity.save(
          token,
          userId,
          state.postId,
          state.saved,
          state.saves,
        );
      } else if (await activity.spread(token, state.postId, sourceId, remove)) {
        onChanged?.();
      }
    } catch (error) {
      Alert.alert(
        'Action failed',
        error instanceof Error ? error.message : 'Please try again.',
      );
    }
  };
  const toggleComments = () => {
    if (state.postId) setCommentOpen(open => !open);
  };
  const owner = state.ownerId === userId;
  const peopleProps = {
    token,
    postId: state.postId || '',
    onOpenProfile,
    onClose: closePanel,
    renderPerson,
  };
  return (
    <>
      <View style={styles.card}>
        {copy && (
          <Pressable
            style={styles.sharer}
            disabled={!state.ownerId || !onOpenProfile}
            accessibilityRole="button"
            accessibilityLabel={'View profile of ' + state.name}
            onPress={() => state.ownerId && onOpenProfile?.(state.ownerId)}
          >
            <Avatar
              small
              memberId={state.ownerId}
              name={state.name}
              role={state.role}
              profilePicture={state.profilePicture}
            />
            <View style={styles.flex}>
              <Text style={styles.postName}>Spread by {state.name}</Text>
              <Text style={styles.postMeta}>
                {state.time} · {roleInitial(state.role)} {state.role}
              </Text>
            </View>
          </Pressable>
        )}
        <View style={styles.postHeaderRow}>
          <PostAuthor
            post={state}
            token={token}
            viewer={userId}
            onOpenProfile={onOpenProfile}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Post options"
            disabled={managing}
            style={styles.moreButton}
            onPress={() => setMenuOpen(value => !value)}
          >
            <Text style={styles.more}>•••</Text>
          </Pressable>
        </View>
        {menuOpen ? (
          <View style={styles.actionMenu}>
            {owner && !copy && !!state.postId && (
              <Pressable
                accessibilityRole="button"
                disabled={managing}
                onPress={() => openPanel('edit')}
              >
                <Text style={styles.menuAction}>Edit post</Text>
              </Pressable>
            )}
            {owner ? (
              state.postId ? (
                <OwnerActions
                  onDeleted={
                    copy
                      ? () => activity.removedSpread(sourceId, state.spreads)
                      : undefined
                  }
                  token={token}
                  postId={state.postId}
                  visibility={state.visibility}
                  onBusy={setManaging}
                  onSaved={value => {
                    setState(current => ({ ...current, visibility: value }));
                    setMenuOpen(false);
                  }}
                />
              ) : (
                <Text style={styles.mutedText}>Post options unavailable.</Text>
              )
            ) : (
              <Pressable
                accessibilityRole="button"
                disabled={!state.postId}
                onPress={() => openPanel('report')}
              >
                <Text style={styles.menuAction}>Report</Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              disabled={managing || !state.postId}
              onPress={() => openPanel('tags')}
            >
              <Text style={styles.menuAction}>Tag</Text>
            </Pressable>
          </View>
        ) : null}
        {!!state.title && state.title !== state.content && (
          <LinkedPostText title text={state.title} />
        )}
        {!!state.content && <LinkedPostText text={state.content} />}
        {!state.title && !state.content && !state.media?.filename && (
          <Text style={styles.postText}>
            Shared an update with the Thinkers community.
          </Text>
        )}
        {state.media && (
          <PostAttachment
            file={state.media}
            hint={state.contentType}
            token={token}
          />
        )}
        <View style={styles.actionRow}>
          <PostAction
            label="♡ Salute"
            count={state.salutes}
            selected={state.saluted}
            color={colors.action}
            busy={state.reacting}
            onPress={() => act('salute')}
            listLabel="View Salutes"
            onCount={() => openPanel('salute')}
          />
          <PostAction
            label="☹ Hate"
            count={state.hates}
            selected={state.hated}
            color={colors.danger}
            busy={state.reacting}
            onPress={() => act('hate')}
            listLabel="View Hates"
            onCount={() => openPanel('hate')}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: commentOpen }}
            style={styles.postAction}
            onPress={toggleComments}
          >
            <Text style={styles.action}>◌ Compliment {state.compliments}</Text>
          </Pressable>
          <PostAction
            label="↗ Spread"
            count={state.spreads}
            selected={state.spread}
            busy={source?.spreading}
            onPress={() => act('spread')}
            listLabel="View Spreads"
            onCount={() => openPanel('spread')}
          />
          <PostAction
            label="▱ Save"
            count={state.saves}
            selected={state.saved}
            busy={state.saving}
            onPress={() => act('save')}
            listLabel="View Saves"
            onCount={owner ? () => openPanel('saved') : undefined}
          />
          <PostAction
            label="Tag"
            count={state.tags}
            onPress={() => openPanel('tags')}
            listLabel="View tags"
            onCount={() => openPanel('tags')}
          />
        </View>
        {commentOpen && state.postId && (
          <Compliments
            key={state.postId}
            token={token}
            userId={userId}
            postId={state.postId}
            total={state.compliments}
            onOpenProfile={onOpenProfile}
          />
        )}
      </View>
      {!!state.postId && panel === 'edit' && owner && !copy && (
        <Editor
          token={token}
          postId={state.postId}
          title={state.title}
          content={state.content}
          hasMedia={!!state.media?.filename}
          onClose={closePanel}
        />
      )}
      {!!state.postId && panel === 'report' && !owner && (
        <ReportForm token={token} postId={state.postId} onClose={closePanel} />
      )}
      {!!state.postId && panel === 'tags' && (
        <TagPeople {...peopleProps} viewerId={userId} />
      )}
      {!!state.postId &&
        panel &&
        (panel === 'salute' ||
          panel === 'hate' ||
          panel === 'spread' ||
          (panel === 'saved' && owner)) && (
          <ActionUsers key={panel} {...peopleProps} action={panel} />
        )}
    </>
  );
}

function Compliments({
  token,
  userId,
  postId,
  total,
  onOpenProfile,
}: {
  token: string;
  userId: string;
  postId: string;
  total: number;
  onOpenProfile?: OpenProfile;
}) {
  const discussion = useCompliments(token, userId, postId, total);
  const {
    thread,
    loading,
    problem,
    parent,
    value,
    edit,
    sending,
    replyTo,
    submit,
    canSend,
    sendError,
  } = discussion;
  const tooLong = value.trim().length > 1000;
  const composer = (
    <View style={styles.complimentComposer}>
      <TextInput
        style={styles.commentInput}
        multiline
        editable={!sending}
        accessibilityLabel={parent ? 'Write a reply' : 'Write a compliment'}
        placeholder={parent ? 'Write a reply...' : 'Write a compliment...'}
        placeholderTextColor={colors.muted}
        value={value}
        onChangeText={edit}
      />
      {tooLong && (
        <Text accessibilityRole="alert" style={styles.complimentError}>
          Use 1,000 characters or fewer.
        </Text>
      )}
      {!!sendError && (
        <Text accessibilityRole="alert" style={styles.complimentError}>
          {sendError}
        </Text>
      )}
      <View style={styles.complimentButtons}>
        {parent && (
          <Pressable
            accessibilityRole="button"
            style={styles.replyButton}
            onPress={() => replyTo()}
            disabled={sending}
          >
            <Text style={styles.linkText}>Cancel reply</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={parent ? 'Send reply' : 'Post compliment'}
          style={[styles.commentButton, !canSend && styles.buttonDisabled]}
          disabled={!canSend}
          onPress={submit}
        >
          <Text style={styles.commentButtonText}>
            {sending ? 'Sending…' : parent ? 'Send reply' : 'Post'}
          </Text>
        </Pressable>
      </View>
    </View>
  );

  function author(row: Compliment) {
    const name = row.fullName || row.user?.fullName || 'Thinkers member';
    const role = roleOf(row.role || row.user?.role);
    return (
      <View>
        <Pressable
          disabled={!row.user_id || !onOpenProfile}
          accessibilityRole="button"
          accessibilityLabel={'View profile of ' + name}
          onPress={() => row.user_id && onOpenProfile?.(row.user_id)}
          style={styles.actionUserRow}
        >
          <Avatar
            small
            memberId={row.user_id}
            role={role}
            name={name}
            profilePicture={row.profilePicture || row.user?.profilePicture}
          />
          <View style={styles.flex}>
            <Text style={styles.commentAuthor}>{name}</Text>
            {!!row.complimented_at && (
              <Text style={styles.mutedText}>
                {formatPostDate(row.complimented_at)}
              </Text>
            )}
          </View>
        </Pressable>
        <LinkedPostText text={row.reply || ''} />
      </View>
    );
  }
  return (
    <View style={styles.commentBox}>
      <Text style={styles.sectionTitle}>Compliments ({total})</Text>
      {!!discussion.notice && (
        <Text accessibilityLiveRegion="polite" style={styles.mutedText}>
          {discussion.notice}
        </Text>
      )}
      <RequestState state={discussion} subject="compliments" />
      {!problem && !loading && !thread.rows.length && (
        <Text style={styles.mutedText}>Be the first to add a compliment.</Text>
      )}
      {!loading && !sending && !problem && !parent && (
        <Pressable
          accessibilityRole="button"
          style={styles.replyButton}
          onPress={discussion.refresh}
        >
          <Text style={styles.linkText}>Refresh compliments</Text>
        </Pressable>
      )}
      {thread.more && !problem && !loading && (
        <Pressable
          accessibilityRole="button"
          style={styles.replyButton}
          onPress={discussion.older}
        >
          <Text style={styles.linkText}>Load older compliments</Text>
        </Pressable>
      )}
      {thread.rows.map(row => (
        <View key={row._id} style={styles.commentBox}>
          {author(row)}
          {Array.isArray(row.replies) &&
            row.replies.map(reply => (
              <View key={reply._id} style={styles.complimentReply}>
                {author(reply)}
              </View>
            ))}
          {parent === row._id ? (
            composer
          ) : (
            <Pressable
              accessibilityRole="button"
              disabled={sending || loading || !!problem}
              accessibilityLabel={
                'Reply to ' +
                (row.fullName || row.user?.fullName || 'compliment')
              }
              onPress={() => replyTo(row._id)}
              style={styles.replyButton}
            >
              <Text style={styles.linkText}>Reply</Text>
            </Pressable>
          )}
        </View>
      ))}
      {!parent && problem !== 'private' && problem !== 'expired' && composer}
    </View>
  );
}

function SearchScreen({
  viewerId,
  role,
  token,
  onOpenProfile,
}: {
  viewerId: string;
  role: Role;
  token: string;
  onOpenProfile: (id: string) => void;
}) {
  const [query, setQuery] = useRouteState('query', '');
  const [selectedRole, setSelectedRole] = useRouteState('role', 'all');

  const [tab, setTab] = useRouteState('searchTab', 'People');
  const [filters, setFilters] = useRouteState('postFilters', initialFilters);
  const people = tab === 'People';
  const active =
    selectedRole !== 'all' ||
    (!people && (filters.type !== 'all' || !!filters.area));
  const header = (
    <>
      <Text style={styles.screenHeading}>Search</Text>
      <DiscoveryTabs
        tabs={['People', 'Posts & media']}
        value={tab}
        select={setTab}
      />
      <TextInput
        style={styles.searchInput}
        placeholder={people ? 'Search people...' : 'Search posts and media...'}
        value={query}
        onChangeText={setQuery}
      />
      <Text style={styles.fieldLabel}>Role</Text>
      <View style={styles.chipRow}>
        {['All', ...roles].map(item => (
          <Pressable
            key={item}
            accessibilityRole="button"
            accessibilityState={{
              selected: selectedRole === (item === 'All' ? 'all' : item),
            }}
            onPress={() => setSelectedRole(item === 'All' ? 'all' : item)}
          >
            <Text
              style={[
                styles.chip,
                (item === 'All'
                  ? selectedRole === 'all'
                  : selectedRole === item) && {
                  backgroundColor: `${colors.roles[role]}22`,
                  color: colors.roles[role],
                },
              ]}
            >
              {item}
            </Text>
          </Pressable>
        ))}
      </View>
      {!people && <PostFilters filters={filters} change={setFilters} />}
      {active && (
        <Pressable
          accessibilityRole="button"
          style={styles.card}
          onPress={() => {
            setSelectedRole('all');
            if (!people) setFilters(initialFilters);
          }}
        >
          <Text style={styles.linkText}>Clear filters</Text>
        </Pressable>
      )}
    </>
  );
  if (people)
    return (
      <PeopleSearch
        header={header}
        token={token}
        userId={viewerId}
        query={query.trim()}
        selectedRole={selectedRole}
        onOpenProfile={onOpenProfile}
      />
    );
  const options = { ...filters, query: query.trim(), role: selectedRole };
  return (
    <PostListScreen
      title="Posts and media"
      header={header}
      listKey={JSON.stringify(options)}
      delay={300}
      token={token}
      userId={viewerId}
      onOpenProfile={onOpenProfile}
      kind={filters.type}
      emptyTitle="No matching posts or media"
      hint="Try another search or change the filters."
      load={page => searchPosts(token, viewerId, options, page)}
    />
  );
}

function PeopleSearch({
  header,
  token,
  query,
  selectedRole,
  onOpenProfile,
}: ListProps & {
  header: React.ReactNode;
  query: string;
  selectedRole: string;
}) {
  const request = useRoutePages(
    JSON.stringify([query, selectedRole]),
    async page => {
      const response = await searchUsers(token, query, selectedRole, page);
      return { rows: response.users, pagination: response.pagination };
    },
    person => person.user_id,
    { delay: 300 },
  );
  const results = request.data || [];
  return (
    <RouteScroll
      contentContainerStyle={styles.screenPad}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={!!request.refreshing}
          onRefresh={request.refresh}
        />
      }
    >
      {header}

      {request.data &&
        (results.length ? (
          <WindowRows
            rows={results}
            estimate={90}
            rowKey={item => item.user_id}
            render={item => (
              <Pressable
                accessibilityLabel={'View profile of ' + publicName(item)}
                key={item.user_id}
                accessibilityRole="button"
                style={[styles.card, styles.searchRow]}
                onPress={() => onOpenProfile(item.user_id)}
              >
                <Avatar
                  memberId={item.user_id}
                  name={publicName(item)}
                  role={roleOf(item.user_role || item.role)}
                  profilePicture={item.profilePicture}
                />
                <View style={styles.searchResultText}>
                  <Text style={styles.postName}>{publicName(item)}</Text>
                  <Text style={styles.mutedText}>
                    <RoleText role={roleOf(item.user_role || item.role)} />
                  </Text>
                </View>
              </Pressable>
            )}
          />
        ) : (
          !request.problem &&
          !request.loading && (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>No people found</Text>
              <Text style={styles.mutedText}>Try another name or role.</Text>
            </View>
          )
        ))}
      {!request.refreshing && (
        <RequestState state={request} subject="search results" />
      )}
      <More list={request} label="Load more people" />
    </RouteScroll>
  );
}

function roleInitial(role?: Role | string) {
  return String(role || 'Socializer')
    .toLowerCase()
    .startsWith('research')
    ? 'R'
    : String(role || '')
        .toLowerCase()
        .startsWith('invest')
    ? 'I'
    : 'S';
}
function RoleText({ role }: { role: Role }) {
  return (
    <Text style={[styles.roleBadgeText, { color: colors.roles[role] }]}>
      {roleInitial(role)} · {role}
    </Text>
  );
}
function Avatar({
  memberId,
  name,
  role,
  profilePicture,
  small = false,
}: {
  memberId?: string;
  name: string;
  role: Role;
  profilePicture?: string | null;
  small?: boolean;
}) {
  const self = useSelf();
  const photo =
    memberId === self.id ? self.picture || profilePicture : profilePicture;
  const color = colors.roles[role] || colors.roles.Socializer;
  return (
    <View
      style={[
        small ? styles.profileAvatarSmall : styles.avatar,
        { backgroundColor: `${color}22`, borderColor: color },
        styles.avatarRing,
      ]}
    >
      {photo ? (
        <Image
          accessibilityLabel={name}
          source={{ uri: mediaUrl(photo) }}
          style={small ? styles.avatarImageSmall : styles.avatarImage}
        />
      ) : (
        <Text style={[styles.avatarText, { color }]}>{roleInitial(role)}</Text>
      )}
    </View>
  );
}

function LiveMessagesScreen({
  target,
  share,
  onOpenProfile,
  token,
  userId,
}: {
  target?: Contact;
  share?: string;
  onOpenProfile: OpenProfile;
  token: string;
  userId: string;
}) {
  const model = useMessageThreads(token, userId, target, share);
  const {
    contactState,
    contacts,
    current,
    thread,
    canSend,
    select,

    send,
    reload,
    older,
    refresh,
  } = model;
  const chatList = useRef<React.ElementRef<typeof ScrollView>>(null);
  const followEnd = useRef(true);
  const dragging = useRef(false);
  React.useLayoutEffect(() => {
    followEnd.current = true;
    dragging.current = false;
  }, [current?.id]);
  function scrollLatest() {
    if (followEnd.current && thread.messages.length) chatList.current?.scrollToEnd({ animated: false });
  }
  function chooseContact() {
    followEnd.current = false;
    chatList.current?.scrollTo({ y: 0, animated: true });
  }
  const recipient = current?.fullName || 'Thinkers member';
  return (
    <View style={styles.flex}>
      <RouteScroll
        scrollRef={chatList}
        onScrollBeginDrag={() => {
          dragging.current = true;
          followEnd.current = false;
        }}
        onScroll={({ nativeEvent: event }) => {
          if (dragging.current)
            followEnd.current =
              event.contentSize.height -
                event.contentOffset.y -
                event.layoutMeasurement.height <
              64;
        }}
        onScrollEndDrag={() => {
          dragging.current = false;
        }}
        onContentSizeChange={scrollLatest}
        onLayout={scrollLatest}
        refreshControl={
          <RefreshControl
            refreshing={!!contactState.refreshing}
            onRefresh={refresh}
          />
        }
        contentContainerStyle={styles.screenPad}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.screenHeading}>Messages</Text>
        <Text style={styles.screenSubheading}>
          {model.ready
            ? 'Connected · Select a conversation'
            : 'Reconnecting · Checking for messages automatically'}
        </Text>

        {target && !current && (
          <RequestState state={model.requested} subject="recipient" />
        )}
        {(contactState.data || contacts.length > 0) &&
          (contacts.length ? (
            <ScrollView horizontal keyboardShouldPersistTaps="handled">
              {contacts.map(contact => {
                const selected = current?.id === contact.id;
                const name = contact.fullName || 'Thinkers member';
                const role = roleOf(contact.role || contact.user_role);
                return (
                  <View
                    key={contact.id}
                    style={[
                      styles.messageRow,
                      styles.contactCard,
                      selected && styles.selectedContact,
                    ]}
                  >
                    <Pressable
                      accessibilityLabel={'View profile of ' + name}
                      accessibilityRole="button"
                      onPress={() => onOpenProfile(contact.id)}
                    >
                      <Avatar
                        name={name}
                        role={role}
                        memberId={contact.id}
                        profilePicture={contact.profilePicture}
                      />
                      {contact.isOnline && <View style={styles.onlineDot} />}
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      accessibilityLabel={'Chat with ' + name}
                      style={styles.flex}
                      onPress={() => select(contact.id)}
                    >
                      <Text style={styles.postName}>{name}</Text>
                      <Text style={styles.mutedText}>
                        <RoleText role={role} />
                        {contact.unreadCount
                          ? ' · ' + contact.unreadCount + ' unread'
                          : ''}
                      </Text>
                    </Pressable>
                  </View>
                );
              })}
            </ScrollView>
          ) : (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>No conversations yet</Text>
              <Text style={styles.mutedText}>
                Follow or message a Thinkers member to start a conversation.
              </Text>
            </View>
          ))}
        {!contactState.refreshing && (
          <RequestState state={contactState} subject="contacts" />
        )}
        <More list={contactState} label="Load more contacts" />
        {current && (
          <React.Fragment key={current.id}>
            {thread.receiptError && (
              <Pressable accessibilityRole="button" onPress={model.retryRead}>
                <Text style={styles.linkText}>Retry marking as read</Text>
              </Pressable>
            )}
            {thread.loading && (
              <ActivityIndicator
                color={colors.primary}
                accessibilityLabel="Loading conversation"
              />
            )}
            {thread.private && (
              <Text style={styles.infoText}>This conversation is private.</Text>
            )}
            {thread.historyError && (
              <View style={styles.infoBox}>
                <Text style={styles.infoText}>
                  Unable to load this conversation.
                </Text>
                <Pressable
                  onPress={reload}
                  disabled={thread.sending}
                  accessibilityRole="button"
                >
                  <Text style={styles.linkText}>Reload messages</Text>
                </Pressable>
              </View>
            )}
            {thread.hasOlder && !thread.loading && !thread.sending && (
              <Pressable
                style={styles.card}
                accessibilityRole="button"
                onPress={older}
              >
                <Text style={styles.linkText}>Load older messages</Text>
              </Pressable>
            )}
            <WindowRows
              rows={thread.messages}
              initial={52}
              estimate={102}
              rowKey={(m, i) =>
                current.id + ':' + (m._id || m.timestamp + String(i))
              }
              render={(message, index) => (
                <View key={message._id || String(index)} style={styles.card}>
                  <Text style={styles.mutedText}>
                    {message.sender === userId ? 'You' : recipient}
                  </Text>
                  {!!message.text && (
                    <LinkedPostText formatted text={message.text} />
                  )}
                  {message.fileUrl && (
                    <PostAttachment
                      token={token}
                      file={{
                        filename: message.fileUrl,
                        originalname: message.fileName,
                        mimetype: message.type,
                      }}
                    />
                  )}
                  {message.sender === userId && (
                    <Text style={styles.mutedText}>
                      {message.isRead ? 'Read' : 'Sent'}
                    </Text>
                  )}
                </View>
              )}
            />
          </React.Fragment>
        )}
      </RouteScroll>
      {current && (
        <View key={current.id} style={styles.messageFooter}>
          <View style={styles.recipientRow}>
            <Text style={[styles.postName, styles.flex]} numberOfLines={1}>
              To {recipient}
              {model.typing
                ? ' · typing…'
                : current.isOnline
                ? ' · Online'
                : ''}
            </Text>
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={chooseContact}
            >
              <Text style={styles.linkText}>Contacts ↑</Text>
            </Pressable>
          </View>
          {thread.sendError && (
            <View style={styles.retryRow}>
              <Text
                style={[styles.mutedText, styles.flex]}
                accessibilityRole="alert"
              >
                Send failed. {thread.sendError}
              </Text>
              <Pressable
                onPress={() => {
                  followEnd.current = true;
                  send();
                }}
                disabled={!canSend}
                accessibilityRole="button"
                style={styles.retryButton}
              >
                <Text style={styles.secondaryButtonText}>Retry</Text>
              </Pressable>
            </View>
          )}
          <ChatTools
            model={model}
            recipient={recipient}
            inputStyle={styles.composerInput}
            sendButton={
              <Pressable
                accessibilityLabel={'Send to ' + recipient}
                accessibilityRole="button"
                style={[styles.sendButton, !canSend && styles.buttonDisabled]}
                onPress={() => {
                  followEnd.current = true;
                  send();
                }}
                disabled={!canSend}
              >
                {thread.sending ? (
                  <ActivityIndicator color={colors.surface} />
                ) : (
                  <Text style={styles.sendText}>➤</Text>
                )}
              </Pressable>
            }
          />
        </View>
      )}
    </View>
  );
}

function LiveNotificationsScreen({
  onOpenProfile,
  token,
  userId,
}: {
  onOpenProfile: OpenProfile;
  token: string;
  userId: string;
}) {
  const live = useInboxState();
  const busy = useRef(false);
  const [failed, setFailed] = useState(false);
  const request = useRoutePages(
    userId,
    async page => {
      const result = await getNotifications(token, userId, page);
      return { rows: result.data, pagination: result.pagination };
    },
    row => row._id,
    { keepDepthOnRefresh: true },
  );
  const revision = live.sync + '/' + live.alertsVersion;
  const seen = useRef(revision);
  useEffect(() => {
    if (seen.current !== revision) {
      seen.current = revision;
      request.refresh();
    }
  }, [revision, request]);
  async function open(item: Notification, id?: string) {
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    try {
      if (item._id && !item.isRead && !live.readIds.has(item._id))
        await live.confirmAlert(item._id);
      if (item.post_id) live.go('post', item.post_id);
      else if (id) onOpenProfile(id);
      else
        Alert.alert(
          item.title || 'Notification',
          item.message || 'New Thinkers activity',
        );
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
    }
  }
  const items = request.data || [];
  return (
    <RouteScroll
      contentContainerStyle={styles.screenPad}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={!!request.refreshing}
          onRefresh={() => {
            request.refresh();
            live.refreshAlerts();
          }}
        />
      }
    >
      <Text style={styles.screenHeading}>Notifications</Text>
      <Text style={styles.screenSubheading}>
        Live activity from your Thinkers account.
      </Text>

      {failed && (
        <Text accessibilityRole="alert" style={styles.infoText}>
          Could not mark as read. Tap the notification to retry.
        </Text>
      )}
      {request.data &&
        (items.length ? (
          <WindowRows
            rows={items}
            estimate={82}
            rowKey={(row, i) => row._id || String(i)}
            render={(item, index) => {
              const actor = item.actorDetail;
              const id = item.actor_id || actor?.user_id || actor?._id;
              const name = actor?.fullName || 'Thinkers';
              const role = roleOf(actor?.role);
              return (
                <Pressable
                  key={item._id || index}
                  style={styles.notificationRow}
                  accessibilityRole="button"
                  accessibilityLabel={
                    item.post_id
                      ? 'Open post from ' + name
                      : id
                      ? 'View profile of ' + name
                      : item.title || item.message
                  }
                  onPress={() => open(item, id)}
                >
                  {id || actor?.fullName ? (
                    <Avatar
                      name={name}
                      role={role}
                      memberId={id}
                      profilePicture={
                        actor?.profileImage || actor?.profilePicture
                      }
                    />
                  ) : (
                    <Text style={styles.notificationIcon}>◌</Text>
                  )}
                  <View style={styles.flex}>
                    <Text style={styles.postName}>
                      {item.title || item.message || 'New Thinkers activity'}
                    </Text>
                    <Text style={styles.mutedText}>
                      {name} {actor?.role ? <RoleText role={role} /> : null}
                    </Text>
                  </View>
                  {!item.isRead && !live.readIds.has(item._id || '') && (
                    <View style={styles.unreadDot} />
                  )}
                </Pressable>
              );
            }}
          />
        ) : (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>You’re all caught up</Text>
            <Text style={styles.mutedText}>New activity will appear here.</Text>
          </View>
        ))}
      {!request.refreshing && (
        <RequestState state={request} subject="notifications" />
      )}
      <More list={request} label="Load more notifications" />
    </RouteScroll>
  );
}

async function readSection(
  token: string,
  id: string,
  tab: string,
  own: boolean,
) {
  const res = await getProfileTab(token, id, tab);
  if (
    res.status !== 'success' ||
    res.tab !== tab ||
    res.isOwner !== own ||
    !res.data ||
    typeof res.data !== 'object' ||
    Array.isArray(res.data) ||
    (res.data.user_id != null && res.data.user_id !== id)
  )
    throw new Error('Profile section unavailable.');
  return res.data;
}

function LiveProfileScreen({
  onPublish,
  role,
  username,
  token,
  userId,
  ownUserId,
  onNavigate,
  onOpenProfilePosts,
  onOpenProfileCollection,
}: {
  onPublish: () => void;
  role: Role;
  username: string;
  token: string;
  userId: string;
  ownUserId: string;
  onNavigate: (screen: Screen) => void;
  onOpenProfilePosts: (id: string) => void;
  onOpenProfileCollection: (id: string, section: string) => void;
}) {
  const own = userId === ownUserId;
  const [followOverride, setFollowing] = useState<boolean>();
  const followState = useResource(
    userId,
    async () => (await getFollowStatus(token, ownUserId, userId)).isFollowing,
    0,
    !own,
  );
  const following = followOverride ?? followState.data;
  const self = useSelf();
  const visitor = useResource(
    userId,
    () => memberDetail(token, userId, ownUserId),
    0,
    !own,
  );
  const profile = own ? self.detail : visitor;
  const activity = useActivity();
  const [accessVersion, setAccessVersion] = useState(0);
  const overview = useResource(userId + '/' + accessVersion, () =>
    readSection(token, userId, 'overview', own),
  );
  const [followingBusy, setBusy] = useState(false);
  const followingPending = useRef(false);
  const statistics = useResource(userId, async () => {
    const stats = await getStats(token, userId);
    return (
      stats.counts ||
      (stats as { data?: { counts: Record<string, number> } }).data?.counts
    );
  });
  const counts = statistics.data;
  const u = profile.data;
  if (!u) return <RequestState state={profile} subject="profile" />;
  const data = overview.data;
  const suppliedName =
    typeof data?.fullName === 'string' ? data.fullName.trim() : '';
  const person = {
    name:
      u.fullName?.trim() ||
      suppliedName ||
      (own ? u.username || username : 'Thinkers member'),
    picture: own ? self.picture : u.profilePicture,
    role: roleOf(
      u.user_role || u.role || String(data?.role || (own ? role : '')),
    ),
  };
  const openSection = (label: string) => {
    if (label === 'Posts') onOpenProfilePosts(userId);
    else onOpenProfileCollection(userId, label);
  };
  const follow = async () => {
    if (followingPending.current || following === undefined || own) return;
    followingPending.current = true;
    setBusy(true);
    try {
      const result = await toggleFollow(token, ownUserId, userId);
      if (result.status !== 'success')
        throw new Error('Follow change was not confirmed.');
      setFollowing(result.isFollowing ?? !following);
      statistics.retry();
      // Following can grant or revoke the active tab’s private fields.
      setAccessVersion(version => version + 1);
      activity.connectionsChanged();
    } catch (error) {
      Alert.alert(
        'Follow failed',
        error instanceof Error ? error.message : 'Please try again.',
      );
    } finally {
      followingPending.current = false;
      setBusy(false);
    }
  };
  return (
    <RouteScroll contentContainerStyle={styles.screenPad}>
      <View style={styles.profileHero}>
        <View
          style={[
            styles.profileAvatar,
            { borderColor: colors.roles[person.role] },
          ]}
        >
          {person.picture ? (
            <Image
              accessibilityLabel={person.name + ' profile photo'}
              source={{ uri: mediaUrl(person.picture) }}
              style={styles.profileAvatarImage}
            />
          ) : (
            <Text style={styles.profileAvatarText}>
              {roleInitial(person.role)}
            </Text>
          )}
        </View>
        <Text style={styles.screenHeading}>{person.name}</Text>
        <Text
          style={[styles.roleBadgeText, { color: colors.roles[person.role] }]}
        >
          {roleInitial(person.role)} · {person.role}
        </Text>
        <Text style={styles.mutedText}>{roleCopy[person.role].tagline}</Text>
        {own ? (
          <Pressable
            style={styles.secondaryButton}
            onPress={() => onNavigate('profileEdit')}
          >
            <Text style={styles.secondaryButtonText}>Edit profile</Text>
          </Pressable>
        ) : followState.data === undefined ? (
          <RequestState state={followState} subject="follow status" />
        ) : (
          <Pressable
            accessibilityRole="button"
            disabled={followingBusy}
            style={[
              styles.primaryButton,
              styles.followButton,
              followingBusy && styles.buttonDisabled,
            ]}
            onPress={follow}
          >
            <Text style={styles.primaryButtonText}>
              {following ? 'Following' : 'Follow'}
            </Text>
          </Pressable>
        )}
        <ProfileActions
          person={{
            id: userId,
            fullName: person.name,
            role: person.role,
            profilePicture: person.picture,
          }}
          token={token}
          shareable={own || (!!overview.data && !overview.problem)}
          onPublish={onPublish}
        />
      </View>
      <RoleProfileTabs
        key={accessVersion}
        overview={overview}
        token={token}
        userId={userId}
        role={person.role}
        hideUsername={!own}
      />
      <RequestState state={statistics} subject="profile counts" />
      <Text style={styles.sectionTitle}>
        {own ? 'Your profile' : `${person.name}'s profile`}
      </Text>
      <View style={styles.profileGrid}>
        {[
          ['Posts', 'posts'],
          ['Followings', 'followings'],
          ['Followers', 'followers'],
          ['Friends', 'friends'],
          ['Blogs', 'blogs'],
          ['Photos', 'photos'],
          ['Audio', 'audios'],
          ['Videos', 'videos'],
          ['Tags', 'tags'],
          ['Saved', 'saved'],
        ].map(([label, key]) => (
          <Pressable
            key={label}
            accessibilityRole="button"
            accessibilityLabel={label + ' ' + (counts ? counts[key] ?? 0 : '')}
            style={styles.profileItem}
            onPress={() => openSection(label)}
          >
            <Text style={styles.profileItemIcon}>◌</Text>
            <Text style={styles.profileItemText}>{label}</Text>
            <Text style={styles.mutedText}>
              {counts ? counts[key] ?? 0 : '—'}
            </Text>
          </Pressable>
        ))}
      </View>
      {own ? (
        <Pressable
          style={styles.secondaryButton}
          onPress={() => onNavigate('settings')}
        >
          <Text style={styles.secondaryButtonText}>Settings and privacy</Text>
        </Pressable>
      ) : null}
    </RouteScroll>
  );
}

const profileTabsForRole = (
  role: Role,
): Array<{ key: string; label: string }> => [
  { key: 'overview', label: 'Overview' },
  { key: 'personalInfo', label: 'Personal Information' },
  { key: 'professionalInfo', label: 'Professional Information' },
  ...(role === 'Researcher'
    ? [
        { key: 'entrepreneurStartup', label: 'Entrepreneur / Startup' },
        { key: 'productProcessInfo', label: 'Product / Process' },
        { key: 'capitalRaiseOverview', label: 'Capital Raise Overview' },
        { key: 'researcherInfo', label: 'Researcher Information' },
      ]
    : role === 'Investor'
    ? [
        { key: 'investorInfo', label: 'Investor Information' },
        { key: 'investmentOverview', label: 'Investment Overview' },
        { key: 'researcherInfo', label: 'Researcher Information' },
      ]
    : []),
];

function RoleProfileTabs({
  token,
  userId,
  role,
  overview,
  hideUsername = false,
}: {
  token: string;
  userId: string;
  role: Role;
  overview: ReturnType<typeof useResource<Record<string, unknown>>>;
  hideUsername?: boolean;
}) {
  const tabs = profileTabsForRole(role);
  const [selection, setActiveTab] = useRouteState('info', tabs[0].key);
  const activeTab = tabs.some(tab => tab.key === selection)
    ? selection
    : tabs[0].key;
  const section = useResource(
    userId + '/' + activeTab,
    () => readSection(token, userId, activeTab, !hideUsername),
    0,
    activeTab !== 'overview',
  );
  const request = activeTab === 'overview' ? overview : section;
  return (
    <View style={styles.profileTabsCard}>
      <Text style={styles.profileTabsTitle}>Profile information</Text>
      <Text style={styles.profileTabsHint}>
        Swipe horizontally to view all role-specific sections
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator
        contentContainerStyle={styles.profileTabRow}
      >
        {tabs.map(tab => (
          <Pressable
            key={tab.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === tab.key }}
            style={[
              styles.profileTabButton,
              activeTab === tab.key && styles.profileTabButtonActive,
            ]}
            onPress={() => setActiveTab(tab.key)}
          >
            <Text
              style={[
                styles.profileTabButtonText,
                activeTab === tab.key && styles.profileTabButtonTextActive,
              ]}
            >
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      <RequestState state={request} subject="profile information" />
      {request.data && (
        <ProfileFields
          token={token}
          tab={activeTab}
          data={request.data}
          visitor={hideUsername}
        />
      )}
    </View>
  );
}
function EditRoleProfileScreen({
  token,
  userId,
  role,
  onDone,
}: {
  token: string;
  userId: string;
  role: Role;
  onDone: () => void;
}) {
  const editor = useProfileEditor(token, userId);
  const { picture, setPicture } = useSelf();
  const [uploading, setUploading] = useState(false);
  const imagePending = useRef(false);
  const busy = editor.saving || uploading;
  const tabs = profileTabsForRole(role);
  const pickImage = async () => {
    if (busy || imagePending.current) return;
    imagePending.current = true;
    setUploading(true);
    try {
      const asset = await choosePhoto('avatar');
      if (!asset) return;
      const uploaded = await uploadProfileImage(token, asset);
      if (uploaded?.status !== 'success' || !uploaded.profilePicture)
        throw new Error('Your photo could not be verified.');
      setPicture(uploaded.profilePicture);
      Alert.alert('Profile image updated', 'Your profile image was saved.');
    } catch (error) {
      Alert.alert(
        'Image upload failed',
        error instanceof Error ? error.message : 'Please try again.',
      );
    } finally {
      imagePending.current = false;
      setUploading(false);
    }
  };
  const save = async () => {
    try {
      if (!busy && (await editor.save())) {
        const label =
          tabs.find(tab => tab.key === editor.activeTab)?.label || 'Profile';
        Alert.alert('Profile updated', label + ' was saved.');
      }
    } catch (error) {
      Alert.alert(
        'Save failed',
        error instanceof Error ? error.message : 'Please try again.',
      );
    }
  };
  const confirmExit = (leave: () => void) => {
    if (busy) return;
    if (!editor.hasEdits) {
      leave();
      return;
    }
    Alert.alert(
      'Discard unsaved changes?',
      'You have unsaved edits in your profile.',
      [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: leave },
      ],
    );
  };
  useExitGuard(confirmExit);
  const finish = () => confirmExit(onDone);
  return (
    <ScrollView
      contentContainerStyle={styles.screenPad}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.screenHeading}>Edit profile</Text>
      <Text style={styles.screenSubheading}>
        Update your profile and save each section separately.
      </Text>
      <View style={styles.editProfileImage}>
        <View
          style={[styles.profileAvatar, { borderColor: colors.roles[role] }]}
        >
          {picture ? (
            <Image
              source={{ uri: mediaUrl(picture) }}
              style={styles.profileAvatarImage}
            />
          ) : (
            <Text style={styles.profileAvatarText}>{roleInitial(role)}</Text>
          )}
        </View>
        <Pressable
          style={styles.secondaryButton}
          disabled={busy}
          onPress={pickImage}
        >
          <Text style={styles.secondaryButtonText}>Change profile image</Text>
        </Pressable>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.profileTabRow}
      >
        {tabs.map(tab => (
          <Pressable
            key={tab.key}
            disabled={busy}
            accessibilityRole="tab"
            accessibilityState={{ selected: editor.activeTab === tab.key }}
            style={[
              styles.profileTabButton,
              editor.activeTab === tab.key && styles.profileTabButtonActive,
            ]}
            onPress={() => editor.setActiveTab(tab.key)}
          >
            <Text
              style={[
                styles.profileTabButtonText,
                editor.activeTab === tab.key &&
                  styles.profileTabButtonTextActive,
              ]}
            >
              {tab.label}
            </Text>
          </Pressable>
        ))}
      </ScrollView>
      {editor.loading && (
        <ActivityIndicator
          accessibilityLabel="Loading section"
          color={colors.primary}
          style={styles.profileTabLoader}
        />
      )}
      {editor.failed && (
        <View style={styles.infoBox}>
          <Text accessibilityRole="alert" style={styles.infoText}>
            This section could not be loaded. Your saved information is
            unchanged.
          </Text>
          <Pressable accessibilityRole="button" onPress={editor.retry}>
            <Text style={styles.linkText}>Retry</Text>
          </Pressable>
        </View>
      )}
      {editor.data && (
        <ProfileFields
          token={token}
          key={editor.activeTab}
          tab={editor.activeTab}
          data={editor.data}
          editor={{ busy, lock: setUploading, edit: editor.edit }}
        />
      )}
      {uploading && (
        <ActivityIndicator
          color={colors.primary}
          accessibilityLabel="Uploading attachment"
        />
      )}
      {editor.validation && (
        <Text accessibilityRole="alert" style={styles.infoText}>
          {editor.validation}
        </Text>
      )}
      {editor.empty && (
        <Text style={styles.mutedText}>
          This change would clear the entire section. Add a value before saving.
        </Text>
      )}
      <View style={styles.buttonRow}>
        <Pressable
          style={styles.secondaryButton}
          onPress={finish}
          disabled={busy}
        >
          <Text style={styles.secondaryButtonText}>Done</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          style={[
            styles.primaryButtonSmall,
            !editor.canSave && styles.buttonDisabled,
          ]}
          disabled={busy || !editor.canSave}
          onPress={save}
        >
          <Text style={styles.primaryButtonText}>
            {uploading ? 'Uploading…' : busy ? 'Saving…' : 'Save section'}
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

type OpenProfile = (id: string) => void;
type ListProps = { token: string; userId: string; onOpenProfile: OpenProfile };
type ProfileListProps = {
  token: string;
  viewerId: string;
  profileUserId: string;
  onOpenProfile: OpenProfile;
};

function PostListScreen({
  token,
  userId,
  onOpenProfile,
  title,
  subtitle,
  emptyTitle,
  hint,
  load,
  header,
  listKey = title,
  delay = 0,
  kind = 'all',
}: ListProps & {
  title: string;
  subtitle?: string;
  emptyTitle: string;
  hint: string;
  header?: React.ReactNode;
  listKey?: string;
  delay?: number;
  kind?: string;
  load: (
    page: number,
  ) => Promise<{ posts: RemotePost[]; pagination?: PageInfo }>;
}) {
  const activity = useActivity();
  const request = useRoutePages(
    listKey,
    async page => {
      const started = activity.startRead();
      const result = await load(page);
      if (!Array.isArray(result.posts)) throw Error('Missing posts.');
      return {
        rows: result.posts,
        pagination: result.pagination,
        accept: () => activity.accept(result.posts, userId, started),
      };
    },
    post => post._id || post.post_id,
    { size: 10, delay },
  );
  const posts = useVisiblePosts(request.data || []).filter(post =>
    matchesContent(post, kind),
  );
  return (
    <RouteScroll
      contentContainerStyle={styles.screenPad}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={!!request.refreshing}
          onRefresh={request.refresh}
        />
      }
    >
      {header || (
        <>
          <Text style={styles.screenHeading}>{title}</Text>
          <Text style={styles.screenSubheading}>{subtitle}</Text>
        </>
      )}

      <WindowRows
        rows={posts}
        rowKey={(post, index) => post._id || post.post_id || String(index)}
        render={(post, index) => (
          <PostCard
            key={request.revision + '-' + (post._id || post.post_id || index)}
            post={toPostCard(post, userId)}
            token={token}
            userId={userId}
            onOpenProfile={onOpenProfile}
          />
        )}
      />
      {request.data &&
        !posts.length &&
        !request.loading &&
        !request.problem &&
        !request.hasMore && (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>{emptyTitle}</Text>
            <Text style={styles.mutedText}>{hint}</Text>
          </View>
        )}
      {!request.refreshing && (
        <RequestState state={request} subject={title.toLowerCase()} />
      )}
      <More list={request} label="Load more posts" />
    </RouteScroll>
  );
}

function ProfilePostsScreen(props: ProfileListProps) {
  return <ProfileCollectionScreen {...props} section="Posts" />;
}

function ProfileCollectionScreen({
  token,
  viewerId,
  profileUserId,
  section,
  onOpenProfile,
}: ProfileListProps & { section: string }) {
  if (section === 'Tags')
    return (
      <TagsScreen
        token={token}
        viewerId={viewerId}
        profileUserId={profileUserId}
        onOpenProfile={onOpenProfile}
      />
    );
  if (['Followings', 'Followers', 'Friends'].includes(section)) {
    return (
      <ConnectionsScreen
        token={token}
        viewerId={viewerId}
        profileUserId={profileUserId}
        section={section}
        onOpenProfile={onOpenProfile}
      />
    );
  }
  const load = (page: number) =>
    section === 'Saved'
      ? getSavedPosts(token, viewerId, profileUserId, page)
      : section === 'Blogs'
      ? getPosts(token, viewerId, {
          page,
          ownerId: profileUserId,
          type: 'Blog',
          fromPage: 'profileBlogs',
        })
      : section === 'Photos'
      ? getPosts(token, viewerId, {
          page,
          ownerId: profileUserId,
          contentType: 'picture',
          fromPage: 'profilePhotos',
        })
      : section === 'Audio'
      ? getPosts(token, viewerId, {
          page,
          ownerId: profileUserId,
          contentType: 'audio',
          fromPage: 'profileAudios',
        })
      : section === 'Videos'
      ? getPosts(token, viewerId, {
          page,
          ownerId: profileUserId,
          contentType: 'video',
          fromPage: 'profileVideos',
        })
      : getPosts(token, viewerId, {
          page,
          ownerId: profileUserId,
          fromPage: 'profilePosts',
        });
  return (
    <PostListScreen
      token={token}
      userId={viewerId}
      onOpenProfile={onOpenProfile}
      title={section}
      listKey={profileUserId + '/' + section}
      subtitle={
        section === 'Posts'
          ? 'Posts published by this profile.'
          : section + ' for this profile.'
      }
      emptyTitle={'No ' + section.toLowerCase() + ' available'}
      hint={'This profile has no visible ' + section.toLowerCase() + '.'}
      load={load}
    />
  );
}

function ConnectionsScreen({
  token,
  viewerId,
  profileUserId,
  section,
  onOpenProfile,
}: ProfileListProps & { section: string }) {
  const request = useRoutePages(
    profileUserId + '/' + section,
    async page => {
      const relation =
        section === 'Followings'
          ? 'following'
          : section === 'Followers'
          ? 'followers'
          : 'friends';
      const { rows, pagination } = await getConnections(
        token,
        profileUserId,
        relation,
        page,
      );
      const people = await Promise.all(
        rows.map(async row => {
          let user;
          if (!row.fullName || !row.role) {
            try {
              user = await memberDetail(token, row.id, viewerId);
            } catch {
              /* Retain permitted relationship fields when enrichment fails. */
            }
          }
          return {
            id: row.id,
            name: row.fullName || user?.fullName || 'Thinkers member',
            role: roleOf(row.role || user?.user_role || user?.role),
            picture: row.profilePicture || user?.profilePicture,
          };
        }),
      );
      return { rows: people, pagination };
    },
    person => person.id,
  );
  return (
    <RouteScroll
      contentContainerStyle={styles.screenPad}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={!!request.refreshing}
          onRefresh={request.refresh}
        />
      }
    >
      <Text style={styles.screenHeading}>{section}</Text>

      <WindowRows
        rows={request.data || []}
        estimate={108}
        rowKey={person => person.id}
        render={person => (
          <Pressable
            key={person.id}
            accessibilityRole="button"
            accessibilityLabel={'View profile of ' + person.name}
            style={styles.card}
            onPress={() => onOpenProfile(person.id)}
          >
            <Avatar
              memberId={person.id}
              name={person.name}
              role={person.role}
              profilePicture={person.picture}
            />
            <Text style={styles.postName}>{person.name}</Text>
            <Text style={styles.mutedText}>
              {roleInitial(person.role)} · {person.role}
            </Text>
          </Pressable>
        )}
      />
      {request.data?.length === 0 && (
        <Text style={styles.emptyTitle}>
          No {section.toLowerCase()} available
        </Text>
      )}
      {!request.refreshing && (
        <RequestState state={request} subject={section.toLowerCase()} />
      )}
      <More list={request} label="Load more people" />
    </RouteScroll>
  );
}

function TagsScreen({
  token,
  viewerId,
  profileUserId,
  onOpenProfile,
}: ProfileListProps) {
  const [direction, select] = useRouteState<'received' | 'sent'>(
    'direction',
    'received',
  );
  const request = useRoutePages(
    profileUserId + '/' + direction,
    async page => {
      const result = await getUserTags(token, profileUserId, page);
      if (!Array.isArray(result.received) || !Array.isArray(result.sent))
        throw new Error('Tag lists unavailable.');
      return {
        rows: result[direction],
        pagination: result.pagination?.[direction],
      };
    },
    tag => tag._id,
  );
  const tags = request.data;
  const received = direction === 'received';
  return (
    <RouteScroll
      contentContainerStyle={styles.screenPad}
      keyboardShouldPersistTaps="handled"
      refreshControl={
        <RefreshControl
          refreshing={!!request.refreshing}
          onRefresh={request.refresh}
        />
      }
    >
      <Text style={styles.screenHeading}>Tags</Text>
      <View style={styles.tabRow}>
        {(['received', 'sent'] as const).map(key => (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: key === direction }}
            style={[styles.feedTab, key === direction && styles.feedTabActive]}
            onPress={() => select(key)}
          >
            <Text
              style={[
                styles.feedTabText,
                key === direction && styles.feedTabTextActive,
              ]}
            >
              {key === 'received' ? 'Received' : 'Sent'}
            </Text>
          </Pressable>
        ))}
      </View>

      {tags?.length === 0 && (
        <Text style={styles.emptyTitle}>No {direction} tags</Text>
      )}
      <WindowRows
        rows={tags || []}
        rowKey={tag => tag._id}
        render={tag => (
          <TagRow
            key={tag._id}
            tag={tag}
            token={token}
            viewerId={viewerId}
            received={received}
            owner={profileUserId === viewerId}
            onOpenProfile={onOpenProfile}
          />
        )}
      />
      {!request.refreshing && <RequestState state={request} subject="tags" />}
      <More list={request} label="Load more tags" />
    </RouteScroll>
  );
}

function TagRow({
  tag,
  token,
  viewerId,
  received,
  owner,
  onOpenProfile,
}: {
  tag: UserTag;
  token: string;
  viewerId: string;
  received: boolean;
  owner: boolean;
  onOpenProfile: OpenProfile;
}) {
  const person = received ? tag.tagged_by : tag.tagged_to;
  const id = person?._id;
  const fullName = person?.fullName || 'Thinkers member';
  const role = roleOf(person?.role);
  return (
    <View style={styles.card}>
      <Pressable
        style={styles.actionUserRow}
        disabled={!id}
        accessibilityLabel={'View profile of ' + fullName}
        onPress={() => id && onOpenProfile(id)}
      >
        <Avatar
          memberId={id}
          name={fullName}
          role={role}
          profilePicture={person?.profilePicture}
        />
        <View style={styles.flex}>
          <Text style={styles.postName}>
            {received ? 'Tagged by ' : 'Tagged '}
            {fullName}
          </Text>
          <RoleText role={role} />
        </View>
      </Pressable>
      {tag.tagged_at && (
        <Text style={styles.mutedText}>{formatPostDate(tag.tagged_at)}</Text>
      )}
      {!!tag.post.title && tag.post.title !== tag.post.content && (
        <LinkedPostText text={tag.post.title} title />
      )}
      {!!tag.post.content && <LinkedPostText text={tag.post.content} />}
      {!tag.post.content && !tag.post.title && !tag.post.metadata?.media && (
        <Text style={styles.mutedText}>Tagged post</Text>
      )}
      {tag.post.metadata?.media && (
        <PostAttachment
          token={token}
          file={tag.post.metadata.media}
          hint={tag.post.contentType}
        />
      )}
      {received && owner && (
        <TagReadStatus tag={tag} viewerId={viewerId} token={token} />
      )}
    </View>
  );
}

function DiscoveryScreen({
  section,
  ...props
}: ListProps & { section: keyof typeof sections }) {
  const { title, tabs } = sections[section];
  const [tab, setTab] = useRouteState('contentTab', tabs[0]);
  const kind = contentKey(tab);
  return (
    <PostListScreen
      {...props}
      title={tab}
      kind={kind}
      header={
        <>
          <Text style={styles.screenHeading}>{title}</Text>
          <DiscoveryTabs tabs={tabs} value={tab} select={setTab} />
        </>
      }
      emptyTitle={'No ' + tab.toLowerCase() + ' available'}
      hint={'Published ' + tab.toLowerCase() + ' will appear here.'}
      load={page =>
        getPosts(
          props.token,
          props.userId,
          kind === 'blog'
            ? { page, type: 'Blog' }
            : { page, contentType: kind },
        )
      }
    />
  );
}

function BottomNav({
  screen,
  onNavigate,
}: {
  screen: Screen;
  onNavigate: (screen: Screen) => void;
}) {
  const { width, fontScale } = useWindowDimensions();
  const compact = width < 390 * fontScale;
  const { unread, count } = useInboxState();
  const items: Array<{ screen: Screen; label: string; icon: string }> = [
    { screen: 'home', label: 'Home', icon: '⌂' },
    { screen: 'search', label: 'Search', icon: '⌕' },
    { screen: 'create', label: 'Create', icon: '+' },
    { screen: 'messages', label: 'Messages', icon: '✉' },
    { screen: 'notifications', label: 'Alerts', icon: '♧' },
    { screen: 'profile', label: 'Profile', icon: '◯' },
  ];
  return (
    <View style={styles.bottomNav}>
      {items.map(item => (
        <Pressable
          key={item.screen}
          accessibilityRole="tab"
          accessibilityState={{ selected: screen === item.screen }}
          accessibilityLabel={item.label}
          accessibilityValue={{
            text:
              item.screen === 'messages'
                ? inboxTotal(unread || {}) + ' unread'
                : item.screen === 'notifications'
                ? count + ' unread'
                : undefined,
          }}
          style={styles.bottomItem}
          onPress={() => onNavigate(item.screen)}
        >
          <Text
            style={[
              styles.bottomIcon,
              screen === item.screen && styles.bottomActive,
            ]}
            maxFontSizeMultiplier={1.4}
          >
            {item.icon}
          </Text>
          {item.screen === 'messages' && <Badge messages />}
          {item.screen === 'notifications' && <Badge />}
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={[
              styles.bottomLabel,
              compact && styles.compactLabel,
              screen === item.screen && styles.bottomActive,
            ]}
          >
            {item.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

function Drawer({
  onSelf,
  role,
  profilePicture,
  selected,
  onClose,
  onNavigate,
  onLogout,
}: {
  onSelf: () => void;
  role: Role;
  profilePicture?: string | null;
  selected: Screen;
  onClose: () => void;
  onNavigate: (screen: Screen) => void;
  onLogout: () => void;
}) {
  return (
    <View accessibilityViewIsModal style={styles.drawerOverlay}>
      <Pressable
        accessible={false}
        importantForAccessibility="no"
        style={styles.drawerScrim}
        onPress={onClose}
      />
      <View style={styles.drawer}>
        <View style={styles.drawerHeader}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="View my profile"
            onPress={onSelf}
          >
            <Avatar
              name="You"
              role={role}
              profilePicture={profilePicture}
              small
            />
          </Pressable>
          <View style={styles.flex}>
            <Text style={styles.drawerTitle}>Thinkers</Text>
            <Text style={[styles.drawerRole, { color: colors.roles[role] }]}>
              {roleInitial(role)} · {role}
            </Text>
          </View>
          <Pressable
            style={styles.headerTarget}
            accessibilityRole="button"
            accessibilityLabel="Close menu"
            onPress={onClose}
          >
            <Text style={styles.close}>×</Text>
          </Pressable>
        </View>
        <ScrollView>
          {menuItems.map(item => (
            <Pressable
              key={item.screen}
              accessibilityRole="button"
              accessibilityLabel={item.label}
              accessibilityState={{ selected: selected === item.screen }}
              style={[
                styles.drawerItem,
                selected === item.screen && styles.drawerItemActive,
              ]}
              onPress={() => onNavigate(item.screen)}
            >
              <Text style={styles.drawerIcon}>{item.icon}</Text>
              <Text style={styles.drawerLabel}>{item.label}</Text>
            </Pressable>
          ))}
          <Pressable
            style={styles.drawerItem}
            accessibilityRole="button"
            accessibilityLabel="Logout"
            onPress={onLogout}
          >
            <Text style={styles.drawerIcon}>↪</Text>
            <Text style={styles.drawerLabel}>Logout</Text>
          </Pressable>
        </ScrollView>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  moreTarget:{minHeight:48,justifyContent:'center',alignSelf:'flex-start'},
  searchRow:{flexDirection:'row',alignItems:'center',gap:12},
  headerTarget:{minHeight:48,minWidth:48,justifyContent:'center',alignItems:'center'},
  headerTitle:{flex:1,minWidth:0,alignItems:'center'}, compactLabel:{fontSize:10},
  greetingCopy:{flexGrow:1,flexShrink:1,minWidth:160},
  sharer:{flexDirection:'row',alignItems:'center',gap:6,paddingBottom:9,marginBottom:10,borderBottomWidth:1,borderBottomColor:colors.border},
  postTitle:{fontSize:16,fontWeight:'700',color:colors.navy,marginBottom:6},
  postAction: {flexDirection:'row',alignItems:'center',minHeight:48,flexBasis:'32%',minWidth:115,justifyContent:'center',flexGrow:1},
  actionLabel: {minHeight:48,minWidth:48,flexShrink:1,justifyContent:'center',alignItems:'center',paddingHorizontal:3},
  countTarget: {minHeight:48,minWidth:48,alignItems:'center',justifyContent:'center'},
  complimentComposer: {marginTop: 12},
  complimentButtons: {flexDirection:'row',alignItems:'center',justifyContent:'flex-end',columnGap:14},
  replyButton: {minHeight:44,justifyContent:'center',alignSelf:'flex-start'},
  complimentReply: {marginLeft:16,paddingLeft:10,borderLeftWidth:2,borderLeftColor:colors.border,marginTop:8},
  complimentError: {color:colors.danger,fontSize:14,marginTop:6},
  avatarRing: {borderWidth: 2},
  avatarNoRing: {borderWidth: 0},
  searchResultText: {flex:1},
  selectedContact: {borderColor: colors.primary, backgroundColor: '#EEF0FF'},
  messageFooter: {backgroundColor: colors.surface, paddingTop: 8, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: colors.border},
  retryRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  retryButton: {paddingVertical: 12, paddingHorizontal: 14},

  profileFieldImage: {width: 180, height: 120, borderRadius: 10, backgroundColor: '#EEF0F6', marginVertical: 6},
  profileTabsTitle: {fontSize: 16, fontWeight: '900', color: colors.navy, marginBottom: 3}, profileTabsHint: {fontSize: 11, color: colors.muted, marginBottom: 8},
  actionMenu: {backgroundColor: colors.background, borderRadius: 10, padding: 10, marginBottom: 10, borderWidth: 1, borderColor: colors.border}, menuAction: {minHeight:48,justifyContent:'center',fontSize: 13, color: colors.primary, fontWeight: '800', paddingVertical: 8},
  safeArea: {flex: 1, backgroundColor: colors.background}, appRoot: {flex: 1, backgroundColor: colors.background}, content: {flex: 1}, flex: {flex: 1}, loadingScreen: {flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24}, loadingIndicator: {marginVertical: 18},
  header: {minHeight: 64, backgroundColor: colors.primary, paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', paddingVertical:4}, headerBrand: {fontSize: 21, fontWeight: '800', color: colors.surface}, headerRole: {fontSize:12,fontWeight:'700',color:colors.surface}, headerIcon: {fontSize: 25, color: colors.surface}, headerActions: {flexDirection: 'row', minWidth: 48},
  contentType: {paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border}, contentTypeActive: {backgroundColor: colors.primary, borderColor: colors.primary}, contentTypeText: {color: colors.text, fontWeight: '700', fontSize: 12}, contentTypeTextActive: {color: colors.surface, fontWeight: '700', fontSize: 12},
  screenPad: {padding: 18, paddingBottom: 28}, eyebrow: {fontSize: 11, fontWeight: '800', letterSpacing: 1, color: colors.muted}, screenHeading: {fontSize: 25, fontWeight: '800', color: colors.navy, marginTop: 4}, screenSubheading: {fontSize: 14, color: colors.muted, lineHeight: 20, marginTop: 6, marginBottom: 16}, sectionTitle: {fontSize: 18, fontWeight: '800', color: colors.navy, marginTop: 20, marginBottom: 10}, sectionHint: {fontSize: 12, color: colors.muted, marginBottom: 12}, greetingRow: {flexDirection: 'row',flexWrap:'wrap',gap:6, alignItems: 'center', justifyContent: 'space-between', marginBottom: 16}, roleBadge: {paddingHorizontal: 10, paddingVertical: 7, borderRadius: 99}, roleBadgeText: {fontSize: 12, fontWeight: '800'},
  createPrompt: {backgroundColor: colors.surface, borderRadius: 16, padding: 12, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, marginBottom: 16}, avatar: {width: 38, height: 38, borderRadius: 19, backgroundColor: '#E9ECFF', justifyContent: 'center', alignItems: 'center', marginRight: 10}, avatarImage: {width: '100%', height: '100%', borderRadius: 19}, avatarImageSmall: {width: '100%', height: '100%', borderRadius: 22}, avatarText: {fontSize: 16, color: colors.primary, fontWeight: '800'}, promptText: {flex: 1, color: colors.muted, fontSize: 13}, addText: {fontSize: 25, color: colors.primary}, tabRow: {flexDirection:'row',flexWrap:'wrap',gap:7,marginBottom:8}, feedTab: {minHeight:48,justifyContent:'center',paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: '#EEF0F6'}, feedTabActive: {backgroundColor: colors.primary}, feedTabText: {fontSize: 11, color: colors.text, fontWeight: '700'}, feedTabTextActive: {color: colors.surface},
  card: {backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.border}, postHeaderRow: {flexDirection: 'row', alignItems: 'center', marginBottom: 10}, postHeader: {flexDirection: 'row', alignItems: 'center'}, postHeaderAuthor: {flex: 1, minWidth: 0}, postName: {fontSize: 14, fontWeight: '800', color: colors.navy}, postMeta: {fontSize: 11, color: colors.muted, marginTop: 3}, postTypeLabel: {fontSize: 11, color: colors.primary, fontWeight: '800', marginTop: 3}, moreButton: {minHeight:48,width:48,alignItems:'center',justifyContent:'center'}, more: {color: colors.muted, fontWeight: '800', letterSpacing: 1}, postText: {fontSize: 14, color: colors.text, lineHeight: 20}, postLink: {color: colors.primary, textDecorationLine: 'underline'}, readMore: {color: colors.primary, fontWeight: '800', fontSize: 12, marginTop: 6}, actionRow: {flexDirection: 'row', alignItems:'center',flexWrap:'wrap',columnGap:2,justifyContent: 'space-between', marginTop: 14, paddingTop: 4, borderTopWidth: 1, borderTopColor: '#F0F1F4'}, action: {fontSize: 12, color: colors.muted, fontWeight: '700'}, commentBox: {marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border}, commentInput: {backgroundColor: colors.background, borderRadius: 10, paddingHorizontal: 12, minHeight: 42, color: colors.text}, commentButton: {alignSelf: 'flex-end', backgroundColor: colors.primary, borderRadius: 9, paddingHorizontal: 16, paddingVertical: 9, marginTop: 7}, commentButtonText: {color: colors.surface, fontWeight: '800'}, commentText: {fontSize: 12, color: colors.text, lineHeight: 17, marginTop: 9}, commentAuthor: {fontWeight: '800', color: colors.navy}, profileDataCard: {backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 14, marginTop: 14}, profileDataRow: {flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border}, profileDataLabel: {fontSize: 12, color: colors.muted, fontWeight: '700'}, profileDataValue: {fontSize: 12, color: colors.text, maxWidth: '58%', textAlign: 'right'}, profileDataValueWide: {fontSize: 13, color: colors.text, lineHeight: 19}, profileTabsCard: {backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, marginTop: 14}, profileTabRow: {gap: 8, paddingVertical: 4}, profileTabButton: {minHeight:48,justifyContent:'center',paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, backgroundColor: '#EEF0F6'}, profileTabButtonActive: {backgroundColor: colors.primary}, profileTabButtonText: {fontSize: 11, color: colors.text, fontWeight: '700'}, profileTabButtonTextActive: {color: colors.surface}, profileTabLoader: {marginVertical: 22}, profileTabData: {marginTop: 10}, profileFieldBlock: {paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.border}, profileFieldInput: {backgroundColor: colors.background, borderRadius: 9, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, minHeight: 42, marginTop: 5, color: colors.text}, editProfileImage: {alignItems: 'center', marginVertical: 10}, mediaPlaceholder: {height: 130, backgroundColor: '#DDE5F8', borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginTop: 12}, videoLarge: {height: 190, backgroundColor: '#CBD5F4', borderRadius: 16, justifyContent: 'center', alignItems: 'center', marginVertical: 14}, playCircle: {fontSize: 34, color: colors.primary}, mediaText: {fontSize: 12, color: colors.navy, fontWeight: '800', marginTop: 6},
  searchInput: {backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, minHeight: 48, color: colors.text, marginBottom: 18}, input: {backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 13, minHeight: 48, color: colors.text, marginBottom: 14}, multiline: {minHeight: 120, paddingTop: 12}, fieldLabel: {fontSize: 12, fontWeight: '800', color: colors.navy, marginBottom: 7, marginTop: 8}, chipRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10}, chip: {backgroundColor: '#EEF0F6', borderRadius: 99, paddingHorizontal: 11, paddingVertical: 8, fontSize: 11, color: colors.text, fontWeight: '700'}, filterCard: {backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 13, gap: 13}, filterText: {fontSize: 13, color: colors.text}, buttonRow: {flexDirection: 'row', gap: 10, marginTop: 8}, primaryButtonSmall: {flex: 1, backgroundColor: colors.action, paddingVertical: 14, borderRadius: 12, alignItems: 'center'}, secondaryButton: {minHeight:48,justifyContent:'center',borderWidth: 1, borderColor: colors.primary, paddingVertical: 13, borderRadius: 12, alignItems: 'center', paddingHorizontal: 20}, secondaryButtonText: {color: colors.primary, fontWeight: '800'}, infoBox: {backgroundColor: '#E8F2FF', padding: 12, borderRadius: 12, marginBottom: 8}, infoText: {fontSize: 12, color: colors.navy, lineHeight: 18},
  groupTitle: {fontSize: 13, fontWeight: '800', color: colors.navy, paddingVertical: 10}, recipientRow: {flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 32}, followButton: {minWidth: 164, paddingHorizontal: 20}, contactCard: {width: 220, marginRight: 10}, messageRow: {backgroundColor: colors.surface, borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'center', marginBottom: 8, borderWidth: 1, borderColor: colors.border}, onlineDot: {position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: colors.success, bottom: 0, right: 1, borderWidth: 2, borderColor: colors.surface}, mutedText: {fontSize: 12, color: colors.muted, lineHeight: 18}, composer: {paddingVertical: 10, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center'}, composerInput: {flex: 1, backgroundColor: colors.background, borderRadius: 22, paddingHorizontal: 15, minHeight: 48, color: colors.text}, sendButton: {width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center', marginLeft: 8}, sendText: {color: colors.surface, fontSize: 18},
  notificationRow: {backgroundColor: colors.surface, borderRadius: 14, padding: 13, flexDirection: 'row', alignItems: 'center', marginBottom: 8, borderWidth: 1, borderColor: colors.border}, notificationIcon: {fontSize: 22, color: colors.primary, marginRight: 12}, unreadDot: {width: 8, height: 8, borderRadius: 4, backgroundColor: colors.action}, emptyState: {padding: 26, alignItems: 'center', justifyContent: 'center', flex: 1}, emptyTitle: {fontSize: 18, fontWeight: '800', color: colors.navy, marginBottom: 6},
  profileHero: {backgroundColor: colors.surface, borderRadius: 18, alignItems: 'center', padding: 20, borderWidth: 1, borderColor: colors.border}, profileAvatar: {width: 88, height: 88, borderRadius: 44, borderWidth: 4, backgroundColor: '#EEF0FF', justifyContent: 'center', alignItems: 'center', marginBottom: 10}, profileAvatarImage: {width: '100%', height: '100%', borderRadius: 44}, profileAvatarText: {fontSize: 32, color: colors.primary, fontWeight: '800'}, profileGrid: {marginBottom:16,flexDirection: 'row', flexWrap: 'wrap', gap: 9}, profileItem: {flexBasis:132, flexGrow:1, flexShrink:1, backgroundColor:colors.surface,borderRadius:14,padding:13,borderWidth:1,borderColor:colors.border}, profileItemIcon: {fontSize: 20, color: colors.primary}, profileItemText: {fontSize: 13, color: colors.navy, fontWeight: '800', marginTop: 5, marginBottom: 3}, upgradeCard: {backgroundColor: '#E9ECFF', padding: 16, borderRadius: 16, marginTop: 16, marginBottom: 14}, upgradeTitle: {fontSize: 16, color: colors.primaryDark, fontWeight: '800', marginBottom: 4}, mediaGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 10}, mediaTile: {width: '48%', backgroundColor: colors.surface, borderRadius: 14, padding: 18, borderWidth: 1, borderColor: colors.border, minHeight: 130}, mediaTileIcon: {fontSize: 30, color: colors.primary, marginBottom: 14},
  loadMoreButton: {alignSelf: 'center', backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 24, paddingVertical: 12, marginVertical: 10}, loadMoreText: {color: colors.surface, fontWeight: '800'}, actionCount: {fontSize: 12, color: colors.primary, fontWeight: '800', paddingHorizontal: 3}, actionUserRow: {flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.border},
  bottomNav: {minHeight:64, paddingVertical:4,borderTopWidth:1,borderTopColor:colors.border,backgroundColor:colors.surface,flexDirection:'row',alignItems:'stretch'}, bottomItem: {alignItems:'center',justifyContent:'center',minHeight:48,flex:1}, bottomIcon: {fontSize: 20, color: colors.muted, marginBottom: 3}, bottomLabel: {fontSize:11,color:colors.muted,fontWeight:'700',textAlign:'center',maxWidth:'100%'}, bottomActive: {color: colors.primary, fontWeight: '900'},
  drawerOverlay: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', zIndex: 20}, drawerScrim: {flex: 1, backgroundColor: 'rgba(0,0,0,0.35)'}, drawer: {width: '86%',maxWidth:400, backgroundColor: colors.surface, paddingTop: 24, paddingHorizontal: 16, elevation: 8}, drawerHeader: {flexDirection: 'row', alignItems: 'center', paddingBottom: 18, borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: 8}, profileAvatarSmall: {width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginRight: 10}, drawerTitle: {fontSize: 18, fontWeight: '800', color: colors.navy}, drawerRole: {fontSize: 11, fontWeight: '800', marginTop: 2}, close: {fontSize: 26, color: colors.muted, marginLeft: 'auto'}, drawerItem: {minHeight:48,justifyContent:'center',flexDirection: 'row', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 10, borderRadius: 10}, drawerItemActive: {backgroundColor: '#EEF0FF'}, drawerIcon: {width: 28, fontSize: 19, color: colors.primary}, drawerLabel: {flexShrink:1,fontSize: 14, color: colors.navy, fontWeight: '700'},
  authRoot: {flex: 1, backgroundColor: colors.background}, authScroll: {padding: 22, paddingTop: 42, alignItems: 'stretch'}, logoImage: {alignSelf: 'center', width: 190, height: 82, marginBottom: 8}, brand: {fontSize: 30, color: colors.navy, fontWeight: '900', textAlign: 'center', marginTop: 4}, authWelcome: {fontSize: 14, color: colors.muted, textAlign: 'center', marginTop: 6, marginBottom: 22}, authCard: {backgroundColor: colors.surface, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: colors.border}, title: {fontSize: 24, color: colors.navy, fontWeight: '800', marginBottom: 10}, primaryButton: {backgroundColor: colors.action, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 6, marginBottom: 10}, buttonDisabled: {opacity: 0.65}, primaryButtonText: {color: colors.surface, fontSize: 14, fontWeight: '800'}, linkText: {minHeight:48,justifyContent:'center',color: colors.primary, fontWeight: '800', textAlign: 'center', paddingVertical: 8}, switchText: {color: colors.navy, textAlign: 'center', fontWeight: '700', marginTop: 10}, roleRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4}, rolePill: {borderWidth: 1, borderColor: colors.border, borderRadius: 99, paddingHorizontal: 11, paddingVertical: 9, backgroundColor: colors.surface}, rolePillText: {fontSize: 11, color: colors.text, fontWeight: '700'}, roleDescription: {fontSize: 12, color: colors.muted, lineHeight: 18, marginBottom: 6}, authFooter: {fontSize: 11, color: colors.muted, textAlign: 'center', marginTop: 18},
});

function App() {
  return <SafeAreaProvider><KeyboardAvoidingView style={styles.flex} enabled={Platform.OS === "android"} behavior="padding"><AppContent /></KeyboardAvoidingView></SafeAreaProvider>;
}

export default App;
