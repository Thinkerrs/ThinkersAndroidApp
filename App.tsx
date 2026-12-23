import React, { useCallback, useEffect, useState, useRef } from 'react';
import {
  Alert,
  BackHandler,
  RefreshControl,
  ActivityIndicator,
  KeyboardAvoidingView,
  Image,
  Linking,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import Video from 'react-native-video';
import { ProfileFields } from './src/ProfileFields';
import { choosePhoto } from './src/profileAssets';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { colors, roleCopy, Role } from './src/theme';
import { FeedTab, Screen } from './src/types';
import { Session, login } from './src/auth';
import {
  getPosts,
  getConnections,
  getUserTags,
  markTagRead,
  UserTag,
  getSavedPosts,
  getActionUsers,
  RemotePost,
  searchUsers,
  getNotifications,
  getStats,
  getPrivacy,
  getUserDetail,
  getProfileTab,
  uploadProfileImage,
  Compliment,
  toggleSave,
  toggleSpread,
  toggleFollow,
  getFollowStatus,
  createPost,
  reportPost,
  tagPost,
} from './src/api';
import { ApiError, mediaUrl } from './src/config';
import {
  OwnerActions,
  PostSession,
  useDeletions,
  usePostList,
  useVisiblePosts,
} from './src/PostManagement';
import { useProfileEditor } from './src/useProfileEditor';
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

type AuthMode = 'login' | 'register';

const roles: Role[] = ['Socializer', 'Researcher', 'Investor'];

type CardPost = {
  postId?: string;
  ownerId?: string;
  displayOwnerId?: string;
  name: string;
  role: Role;
  time: string;
  text: string;
  type: 'Text' | 'Video' | 'Blog';
  postLabel: string;
  contentType?: string;
  mediaFilename?: string;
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
  { screen: 'blog', label: 'Blog Articles', icon: '▤' },
  { screen: 'video', label: 'Thinkers Video', icon: '▶' },
  { screen: 'media', label: 'Photos / Audio', icon: '◉' },
  { screen: 'messages', label: 'Messages', icon: '✉' },
  { screen: 'notifications', label: 'Notifications', icon: '♧' },
  { screen: 'profile', label: 'Profile', icon: '◯' },
  { screen: 'settings', label: 'Settings', icon: '⚙' },
  { screen: 'help', label: 'Help', icon: '?' },
];

function AppContent() {
  const { account, retry, signOut, signedIn, checkFailed } = useAccount();
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [selectedRole, setSelectedRole] = useState<Role>('Socializer');
  useEffect(() => {
    if (authMode !== 'register') return;
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      setAuthMode('login');
      return true;
    });
    return () => listener.remove();
  }, [authMode]);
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
    return (
      <AuthScreen
        expired={account.expired}
        mode={authMode}
        role={selectedRole}
        setMode={setAuthMode}
        setRole={setSelectedRole}
        onComplete={signedIn}
      />
    );
  return (
    <SignedIn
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
  session,
  signOut,
  checkFailed,
  retry,
}: {
  session: Session;
  signOut: () => void;
  checkFailed: boolean;
  retry: () => void;
}) {
  const { current, navigate, back, pop, canGoBack, drawerOpen, setDrawerOpen } =
    useNavigation();
  const { screen, userId, section } = current;
  const identity = useIdentity(session);
  const { picture } = identity;
  const [feedVersion, setFeedVersion] = useState(0);
  return (
    <Identity.Provider value={identity}>
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.appRoot}>
          <Header
            role={session.role}
            onBack={canGoBack ? back : undefined}
            onMenu={() => setDrawerOpen(true)}
            onSearch={() => navigate('search')}
            onNotifications={() => navigate('notifications')}
          />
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
                  profileUserId={userId}
                  profilePostsUserId={userId}
                  profileCollection={section}
                  feedVersion={feedVersion}
                  onPublish={() => setFeedVersion(n => n + 1)}
                  onDone={pop}
                  onNavigate={navigate}
                  onOpenProfile={id =>
                    navigate('profile', id === session.userId ? undefined : id)
                  }
                  onOpenProfilePosts={id => navigate('profilePosts', id)}
                  onOpenProfileCollection={(id, label) =>
                    navigate('profileCollection', id, label)
                  }
                />
              </RouteProvider>
            </PostSession>
          </View>
          <BottomNav screen={screen} onNavigate={navigate} />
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
  mode,
  role,
  setMode,
  setRole,
  onComplete,
}: {
  expired?: boolean;
  mode: AuthMode;
  role: Role;
  setMode: (mode: AuthMode) => void;
  setRole: (role: Role) => void;
  onComplete: (session: Session) => void;
}) {
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [country, setCountry] = useState('India');
  const [password, setPassword] = useState('');
  const [researchArea, setResearchArea] = useState('');
  const [investmentRange, setInvestmentRange] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const submit = async () => {
    if (mode === 'login' && (!identifier.trim() || !password.trim())) {
      Alert.alert(
        'Missing details',
        'Enter your email or username and password.',
      );
      return;
    }
    if (mode === 'register') {
      Alert.alert(
        'Registration verification required',
        'New accounts require email OTP verification and a phone number. That secure registration flow is being connected next.',
      );
      return;
    }
    setSubmitting(true);
    try {
      const nextSession = await login(identifier.trim(), password);
      onComplete(nextSession);
    } catch (error) {
      const message =
        error instanceof ApiError || error instanceof Error
          ? error.message
          : 'Unable to connect to ThinkerSocial.';
      Alert.alert('Login failed', message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.authRoot}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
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
          {expired && mode === 'login' && (
            <Text style={styles.infoText} accessibilityRole="alert">
              Your session has expired. Please sign in again.
            </Text>
          )}
          <View style={styles.authCard}>
            <Text style={styles.title}>
              {mode === 'login' ? 'Login' : 'Create new account'}
            </Text>
            {mode === 'register' && (
              <Field
                label="Full name"
                value={name}
                onChangeText={setName}
                placeholder="Your full name"
              />
            )}
            <Field
              label={mode === 'login' ? 'Email or username' : 'Username'}
              value={identifier}
              onChangeText={setIdentifier}
              placeholder={
                mode === 'login'
                  ? 'Enter email or username'
                  : 'Choose a username'
              }
            />
            {mode === 'register' && (
              <Field
                label="Email"
                value={email}
                onChangeText={setEmail}
                placeholder="you@example.com"
                keyboardType="email-address"
              />
            )}
            <Field
              label="Password"
              value={password}
              onChangeText={setPassword}
              placeholder="Enter password"
              secureTextEntry
            />
            {mode === 'register' && (
              <Field
                label="Country"
                value={country}
                onChangeText={setCountry}
                placeholder="Country"
              />
            )}
            {mode === 'register' && (
              <>
                <Text style={styles.fieldLabel}>Choose your role</Text>
                <View style={styles.roleRow}>
                  {roles.map(item => (
                    <RolePill
                      key={item}
                      role={item}
                      active={item === role}
                      onPress={() => setRole(item)}
                    />
                  ))}
                </View>
                <Text style={styles.roleDescription}>
                  {roleCopy[role].tagline} {roleCopy[role].description}
                </Text>
                {role === 'Researcher' && (
                  <Field
                    label="Area of research"
                    value={researchArea}
                    onChangeText={setResearchArea}
                    placeholder="Technology, health, education..."
                  />
                )}
                {role === 'Investor' && (
                  <Field
                    label="Investment range"
                    value={investmentRange}
                    onChangeText={setInvestmentRange}
                    placeholder="Select amount range"
                  />
                )}
              </>
            )}
            <Pressable
              style={[
                styles.primaryButton,
                submitting && styles.buttonDisabled,
              ]}
              onPress={submit}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.primaryButtonText}>
                  {mode === 'login' ? 'Login' : 'Register'}
                </Text>
              )}
            </Pressable>
            {mode === 'login' && (
              <Pressable
                onPress={() =>
                  Alert.alert(
                    'Password recovery',
                    'We will send a secure recovery link to your registered email.',
                  )
                }
              >
                <Text style={styles.linkText}>Forgot password?</Text>
              </Pressable>
            )}
            <Pressable
              onPress={() => setMode(mode === 'login' ? 'register' : 'login')}
            >
              <Text style={styles.switchText}>
                {mode === 'login'
                  ? 'Create a new account'
                  : 'Already have an account? Login'}
              </Text>
            </Pressable>
          </View>
          <Text style={styles.authFooter}>
            {'Terms & Conditions  ·  Privacy  ·  Help'}
          </Text>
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
            hitSlop={6}
            onPress={onBack}
            accessibilityLabel="Go back"
            accessibilityRole="button"
          >
            <Text style={styles.headerIcon}>←</Text>
          </Pressable>
        )}
        <Pressable onPress={onMenu} hitSlop={12} accessibilityLabel="Open menu">
          <Text style={styles.headerIcon}>☰</Text>
        </Pressable>
      </View>
      <View>
        <Text style={styles.headerBrand}>Thinkers</Text>
        <Text style={[styles.headerRole, { color: colors.roles[role] }]}>
          {role}
        </Text>
      </View>
      <View style={styles.headerActions}>
        <Pressable onPress={onSearch} hitSlop={12} accessibilityLabel="Search">
          <Text style={styles.headerIcon}>⌕</Text>
        </Pressable>
        <Pressable
          onPress={onNotifications}
          hitSlop={12}
          accessibilityLabel="Notifications"
        >
          <Text style={styles.headerIcon}>♧</Text>
        </Pressable>
      </View>
    </View>
  );
}

function MainScreen({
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
    case 'messages':
      return (
        <LiveMessagesScreen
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
      return (
        <LiveVideoScreen
          onOpenProfile={onOpenProfile}
          token={session.token}
          userId={session.userId}
        />
      );
    case 'media':
      return (
        <LiveMediaScreen
          onOpenProfile={onOpenProfile}
          token={session.token}
          userId={session.userId}
        />
      );
    case 'blog':
      return (
        <LiveBlogScreen
          onOpenProfile={onOpenProfile}
          token={session.token}
          userId={session.userId}
        />
      );
    case 'settings':
      return (
        <LiveSettingsScreen token={session.token} userId={session.userId} />
      );
    case 'help':
      return (
        <SimpleScreen
          title="Help"
          text="Find answers, report an issue, or contact Thinkers support."
        />
      );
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
        const response = await readFeedPage(
          token,
          userId,
          tab,
          append ? cursor : undefined,
          deleted,
          () => id === generation.current,
        );
        if (!response || id !== generation.current) return;
        const cards = await Promise.all(
          response.posts.map(async post => {
            const card = toPostCard(post, userId);
            if (card.originalOwnerId && !card.originalProfilePicture) {
              try {
                const detail = await getUserDetail(
                  token,
                  card.originalOwnerId,
                  userId,
                );
                card.originalName = detail.user?.fullName || card.originalName;
                card.originalProfilePicture = detail.user?.profilePicture;
                card.originalRole = (detail.user?.user_role ||
                  detail.user?.role ||
                  card.originalRole) as Role;
                card.name = card.originalName || card.name;
                card.role = card.originalRole || card.role;
                card.profilePicture =
                  card.originalProfilePicture || card.profilePicture;
              } catch {
                /* retain API-provided details */
              }
            }
            return card;
          }),
        );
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
        <View>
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
      {posts.map((post, index) => (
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
      ))}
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

function LinkedPostText({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const isLong = text.length > 280;
  const visibleText =
    isLong && !expanded ? `${text.slice(0, 280).trimEnd()}…` : text;
  return (
    <View>
      <Text style={styles.postText}>
        {visibleText
          .split(/((?:https?:\/\/|www\.)[^\s]+)/gi)
          .map((part, index) =>
            /^https?:\/\//i.test(part) || /^www\./i.test(part) ? (
              <Text
                key={`${part}-${index}`}
                style={styles.postLink}
                onPress={() => openExternalLink(part)}
              >
                {part}
              </Text>
            ) : (
              part
            ),
          )}
      </Text>
      {isLong ? (
        <Pressable
          onPress={() => setExpanded(value => !value)}
          accessibilityRole="button"
        >
          <Text style={styles.readMore}>
            {expanded ? 'Read Less' : 'Read More'}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

function openExternalLink(value: string) {
  const href = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  Linking.openURL(href).catch(() => undefined);
}

function toPostCard(post: RemotePost, viewer: string): CardPost {
  const role = (post.role ||
    post.user_role ||
    post.user?.role ||
    'Socializer') as Role;
  return {
    postId: post._id || post.post_id,
    ownerId: postOwnerId(post),
    displayOwnerId:
      post.original_user?.original_user?.user_id || postOwnerId(post),
    name:
      post.original_user?.original_user?.fullName ||
      (!post.original_user?.original_user?.user_id &&
        (post.fullName || post.user?.fullName)) ||
      'Thinkers member',
    role: roles.includes(
      (post.original_user?.original_user?.user_role || role) as Role,
    )
      ? ((post.original_user?.original_user?.user_role || role) as Role)
      : ('Socializer' as Role),
    time: formatPostDate(
      post.createdAt ||
        post.CreatedTimeStamp ||
        post.created_at ||
        post.updated_at,
    ),
    text:
      post.content ||
      post.text ||
      post.title ||
      'Shared an update with the Thinkers community.',
    type:
      post.type === 'Video' ? 'Video' : post.type === 'Blog' ? 'Blog' : 'Text',
    postLabel: postTypeLabel(post),
    contentType: post.contentType,
    mediaFilename: post.metadata?.media?.filename,
    profilePicture: post.original_user?.original_user?.user_id
      ? post.original_user.original_user.profilePicture
      : post.profilePicture || post.user?.profilePicture,
    originalProfilePicture: post.original_user?.original_user?.profilePicture,
    visibility: (post as any).visibility,
    originalOwnerId: post.original_user?.original_user?.user_id,
    originalName: post.original_user?.original_user?.fullName,
    originalRole: (post.original_user?.original_user?.user_role ||
      'Socializer') as Role,
    ...activityFor(post, viewer),
    spreads: post.numSpread || 0,
    saves: post.numSaved || 0,
    tags: (post as any).numTags || 0,
    spread: Boolean((post as any).isSpread),
    saved: Boolean(post.isSaved),
  };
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
  const state = { ...(onUpdate ? post : local), ...updates };
  const setState: (change: (current: CardPost) => CardPost) => void =
    onUpdate || updateLocal;
  const [imageOpen, setImageOpen] = useState(false);
  const [actionUsersOpen, setActionUsersOpen] = useState(false);
  useEffect(() => {
    if (!onUpdate && post.originalOwnerId && !post.originalProfilePicture)
      getUserDetail(token, post.originalOwnerId, userId)
        .then(detail =>
          setState(current => ({
            ...current,
            name: detail.user?.fullName || current.name,
            profilePicture:
              detail.user?.profilePicture || current.profilePicture,
            role: (detail.user?.user_role ||
              detail.user?.role ||
              current.role) as Role,
            originalName: detail.user?.fullName || current.originalName,
            originalProfilePicture: detail.user?.profilePicture,
            originalRole: (detail.user?.user_role ||
              detail.user?.role ||
              current.originalRole) as Role,
          })),
        )
        .catch(() => undefined);
  }, [
    post.originalOwnerId,
    post.originalProfilePicture,
    token,
    userId,
    onUpdate,
    setState,
  ]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [managing, setManaging] = useState(false);
  const [tagTarget, setTagTarget] = useState('');
  const [commentOpen, setCommentOpen] = useState(false);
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
      if (kind === 'save') await toggleSave(token, userId, state.postId);
      const spreadResult =
        kind === 'spread' ? await toggleSpread(token, state.postId) : undefined;
      setState(current =>
        kind === 'save'
          ? {
              ...current,
              saved: !current.saved,
              saves: Math.max(0, current.saves + (current.saved ? -1 : 1)),
            }
          : {
              ...current,
              spread: spreadResult?.spread ?? !current.spread,
              spreads:
                spreadResult?.numSpread ??
                Math.max(0, current.spreads + (spreadResult?.spread ? 1 : -1)),
            },
      );
      if (kind === 'spread') onChanged?.();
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
  const report = async () => {
    if (!state.postId) return;
    try {
      await reportPost(token, state.postId, 'Other');
      setMenuOpen(false);
      Alert.alert('Reported', 'Thank you. The post has been reported.');
    } catch (error) {
      Alert.alert(
        'Report failed',
        error instanceof Error ? error.message : 'Please try again.',
      );
    }
  };
  const tag = async () => {
    if (!state.postId || !tagTarget.trim()) return;
    try {
      await tagPost(token, state.postId, tagTarget.trim(), userId);
      setTagTarget('');
      Alert.alert('Tagged', 'The user was tagged on this post.');
    } catch (error) {
      Alert.alert(
        'Tag failed',
        error instanceof Error ? error.message : 'Please try again.',
      );
    }
  };
  return (
    <>
      <View style={styles.card}>
        <View style={styles.postHeaderRow}>
          <Pressable
            style={[styles.postHeader, styles.postHeaderAuthor]}
            accessibilityRole="button"
            accessibilityLabel={'View profile of ' + state.name}
            onPress={() =>
              state.displayOwnerId && onOpenProfile?.(state.displayOwnerId)
            }
          >
            <Avatar
              name={state.name}
              memberId={state.displayOwnerId}
              role={state.role}
              profilePicture={state.profilePicture}
            />
            <View style={styles.flex}>
              <Text style={styles.postName}>{state.name}</Text>
              <Text
                style={[styles.postMeta, { color: colors.roles[state.role] }]}
              >
                Posted {state.time} · {roleInitial(state.role)} {state.role}
              </Text>
              <Text style={styles.postTypeLabel}>{state.postLabel}</Text>
            </View>
          </Pressable>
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
            {owner ? (
              state.postId ? (
                <OwnerActions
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
              <Pressable onPress={report}>
                <Text style={styles.menuAction}>Report</Text>
              </Pressable>
            )}
            <TextInput
              style={styles.tagInput}
              placeholder="User ID to tag"
              value={tagTarget}
              onChangeText={setTagTarget}
              placeholderTextColor="#98A2B3"
            />
            <Pressable disabled={managing} onPress={tag}>
              <Text style={styles.menuAction}>Tag</Text>
            </Pressable>
          </View>
        ) : null}
        <LinkedPostText text={state.text} />
        {state.mediaFilename && state.contentType === 'picture' ? (
          <Pressable
            onPress={() => setImageOpen(true)}
            accessibilityRole="button"
            accessibilityLabel="Open shared Thinkers photo"
          >
            <Image
              source={{ uri: mediaUrl(state.mediaFilename) }}
              style={styles.remoteImage}
              resizeMode="cover"
              accessibilityLabel="Shared Thinkers photo"
            />
          </Pressable>
        ) : null}
        {state.mediaFilename && state.contentType === 'video' ? (
          <Video
            source={{ uri: mediaUrl(state.mediaFilename) }}
            style={styles.remoteVideo}
            controls
            resizeMode="contain"
          />
        ) : null}
        {state.mediaFilename && state.contentType === 'audio' ? (
          <Video
            source={{ uri: mediaUrl(state.mediaFilename) }}
            style={styles.audioPlayer}
            controls
          />
        ) : null}
        {state.type === 'Blog' && !state.mediaFilename && (
          <View style={styles.blogPreview}>
            <Text style={styles.blogTitle}>Blog article</Text>
            <Text style={styles.blogText}>
              Read the full article in Thinkers.
            </Text>
          </View>
        )}
        <View style={styles.actionRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{
              selected: state.saluted,
              busy: !!state.reacting,
            }}
            disabled={state.reacting}
            style={styles.reactionTarget}
            onPress={() => act('salute')}
          >
            <Text
              style={[styles.action, state.saluted && { color: colors.action }]}
            >
              ♡ Salute {state.salutes || 0}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{
              selected: state.hated,
              busy: !!state.reacting,
            }}
            disabled={state.reacting}
            style={styles.reactionTarget}
            onPress={() => act('hate')}
          >
            <Text
              style={[styles.action, state.hated && { color: colors.danger }]}
            >
              ☹ Hate {state.hates || 0}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: commentOpen }}
            onPress={toggleComments}
            style={styles.reactionTarget}
          >
            <Text style={styles.action}>◌ Compliment {state.compliments}</Text>
          </Pressable>
          <View style={[styles.spreadAction]}>
            <Pressable onPress={() => act('spread')}>
              <Text
                style={[
                  styles.action,
                  state.spread && { color: colors.primary },
                ]}
              >
                ↗ Spread
              </Text>
            </Pressable>
            <Pressable onPress={() => setActionUsersOpen(true)}>
              <Text style={styles.actionCount}>{state.spreads || 0}</Text>
            </Pressable>
          </View>
          <Pressable onPress={() => act('save')}>
            <Text
              style={[styles.action, state.saved && { color: colors.primary }]}
            >
              ▱ Save {state.saves || 0}
            </Text>
          </Pressable>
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
      <ActionUsersModal
        visible={actionUsersOpen}
        postId={state.postId}
        token={token}
        action="spread"
        onClose={() => setActionUsersOpen(false)}
        onOpenProfile={onOpenProfile}
      />
      <MediaViewer
        visible={imageOpen}
        uri={state.mediaFilename ? mediaUrl(state.mediaFilename) : ''}
        onClose={() => setImageOpen(false)}
      />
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
  const request = useResource(
    JSON.stringify([query, selectedRole]),
    async () => {
      const response = await searchUsers(token, query, selectedRole);
      return Promise.all(
        response.users.map(async user => {
          if (user.profilePicture) return user;
          try {
            const detail = await getUserDetail(token, user.user_id, viewerId);
            return { ...user, profilePicture: detail.user?.profilePicture };
          } catch {
            return user;
          }
        }),
      );
    },
    300,
  );
  const results = request.data || [];
  return (
    <RouteScroll contentContainerStyle={styles.screenPad}>
      <Text style={styles.screenHeading}>Search</Text>
      <Text style={styles.screenSubheading}>
        Find people, ideas, and media across Thinkers.
      </Text>
      <TextInput
        style={styles.searchInput}
        placeholder="Search people..."
        value={query}
        onChangeText={setQuery}
      />
      <Text style={styles.fieldLabel}>Role</Text>
      <View style={styles.chipRow}>
        {['All', ...roles].map(item => (
          <Pressable
            key={item}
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
      <Text style={styles.sectionTitle}>People</Text>
      <RequestState state={request} subject="search results" />
      {request.data &&
        (results.length ? (
          results.map(item => (
            <Pressable
              accessibilityLabel={
                'View profile of ' + (item.fullName || 'Thinkers member')
              }
              key={item.user_id}
              style={styles.card}
              onPress={() => onOpenProfile(item.user_id)}
            >
              <Avatar
                memberId={item.user_id}
                name={item.fullName || 'Thinkers member'}
                role={roleOf(item.user_role || item.role)}
                profilePicture={item.profilePicture}
              />
              <View style={styles.searchResultText}>
                <Text style={styles.postName}>
                  {item.fullName || 'Thinkers member'}
                </Text>
                <Text style={styles.mutedText}>
                  <RoleText role={roleOf(item.user_role || item.role)} />
                </Text>
              </View>
            </Pressable>
          ))
        ) : (
          <View style={styles.card}>
            <Text style={styles.postName}>
              {query ? 'No people found' : 'Start searching'}
            </Text>
            <Text style={styles.mutedText}>
              Search results are loaded from the Thinkers API.
            </Text>
          </View>
        ))}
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

function CreateScreen({
  token,
  userId,
  onPublish,
}: {
  token: string;
  userId: string;
  onPublish: () => void;
}) {
  const [type, setType] = useState('Text');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [drafts, setDrafts] = useState<
    Array<{ title: string; content: string; type: string }>
  >([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem('@thinkersocial/drafts/' + userId)
      .then(value => {
        if (value) setDrafts(JSON.parse(value));
      })
      .catch(() => undefined);
  }, [userId]);
  const saveDraft = async () => {
    const next = [...drafts, { title, content, type }];
    try {
      await AsyncStorage.setItem(
        '@thinkersocial/drafts/' + userId,
        JSON.stringify(next),
      );
      setDrafts(next);
      Alert.alert('Draft saved', 'Your draft is available in Drafts.');
    } catch {
      Alert.alert('Draft could not be saved', 'Please try again.');
    }
  };
  const publish = async () => {
    if (type !== 'Text' || busy) return;
    if (!content.trim()) {
      Alert.alert('Missing content', 'Add content before publishing.');
      return;
    }
    setBusy(true);
    try {
      await createPost(token, userId, content.trim(), title.trim());
      onPublish();
      Alert.alert('Published', 'Your post was published to ThinkerSocial.');
      setTitle('');
      setContent('');
    } catch (error) {
      Alert.alert(
        'Publish failed',
        error instanceof Error ? error.message : 'Please try again.',
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScrollView contentContainerStyle={styles.screenPad}>
      <View style={styles.greetingRow}>
        <Text style={styles.screenHeading}>Create</Text>
        <Pressable
          onPress={() =>
            Alert.alert(
              'Drafts',
              drafts.length
                ? `${drafts.length} saved draft(s) available on this device.`
                : 'No saved drafts yet.',
            )
          }
        >
          <Text style={styles.linkText}>Drafts ({drafts.length})</Text>
        </Pressable>
      </View>
      <View style={styles.chipRow}>
        {['Text', 'Image', 'Audio', 'Video', 'Blog'].map(item => (
          <Pressable
            key={item}
            onPress={() => setType(item)}
            style={[
              styles.contentType,
              type === item && styles.contentTypeActive,
            ]}
          >
            <Text
              style={
                type === item
                  ? styles.contentTypeTextActive
                  : styles.contentTypeText
              }
            >
              {item}
            </Text>
          </Pressable>
        ))}
      </View>
      <Text style={styles.fieldLabel}>Title</Text>
      <TextInput
        style={styles.input}
        placeholder="Give your content a clear title"
        value={title}
        onChangeText={setTitle}
      />
      <Text style={styles.fieldLabel}>Content</Text>
      <TextInput
        style={[styles.input, styles.multiline]}
        placeholder="Spread your ideas with the Thinkers community"
        value={content}
        onChangeText={setContent}
        multiline
        textAlignVertical="top"
      />
      <View style={styles.infoBox}>
        <Text style={styles.infoText}>
          {type === 'Text'
            ? 'Anyone can see this text post.'
            : 'Only public text posts can be published in this version. Select Text to publish or save a draft.'}
        </Text>
      </View>
      <View style={styles.buttonRow}>
        <Pressable style={styles.secondaryButton} onPress={saveDraft}>
          <Text style={styles.secondaryButtonText}>Save draft</Text>
        </Pressable>
        <Pressable
          style={[
            styles.primaryButtonSmall,
            (busy || type !== 'Text') && styles.buttonDisabled,
          ]}
          onPress={publish}
          disabled={busy || type !== 'Text'}
        >
          <Text style={styles.primaryButtonText}>
            {busy ? 'Publishing…' : 'Publish publicly'}
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function LiveMessagesScreen({
  onOpenProfile,
  token,
  userId,
}: {
  onOpenProfile: OpenProfile;
  token: string;
  userId: string;
}) {
  const {
    contactState,
    contacts,
    current,
    thread,
    canSend,
    select,
    edit,
    send,
    reload,
  } = useMessageThreads(token, userId);
  const recipient = current?.fullName || 'Thinkers member';
  return (
    <View style={styles.flex}>
      <RouteScroll
        contentContainerStyle={styles.screenPad}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.screenHeading}>Messages</Text>
        <Text style={styles.screenSubheading}>
          Conversations and online presence from Thinkers.
        </Text>
        <RequestState state={contactState} subject="contacts" />
        {contactState.data &&
          (contacts.length ? (
            contacts.map(contact => {
              const selected = current?.id === contact.id;
              const name = contact.fullName || 'Thinkers member';
              const role = roleOf(contact.role || contact.user_role);
              return (
                <View
                  key={contact.id}
                  style={[
                    styles.messageRow,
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
            })
          ) : (
            <View style={styles.emptyState}>
              <Text style={styles.emptyTitle}>No conversations yet</Text>
              <Text style={styles.mutedText}>
                Follow or message a Thinkers member to start a conversation.
              </Text>
            </View>
          ))}
        {current && (
          <View key={current.id}>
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
            {thread.messages.map((message, index) => (
              <View key={message._id || String(index)} style={styles.card}>
                <Text style={styles.mutedText}>
                  {message.sender === userId ? 'You' : recipient}
                </Text>
                <Text style={styles.postText}>{message.text}</Text>
              </View>
            ))}
          </View>
        )}
      </RouteScroll>
      {current && (
        <View key={current.id} style={styles.messageFooter}>
          <Text style={styles.postName} numberOfLines={1}>
            To {recipient}
          </Text>
          {thread.sendError && (
            <View style={styles.retryRow}>
              <Text
                style={[styles.mutedText, styles.flex]}
                accessibilityRole="alert"
              >
                Send failed. {thread.sendError}
              </Text>
              <Pressable
                onPress={send}
                disabled={!canSend}
                accessibilityRole="button"
                style={styles.retryButton}
              >
                <Text style={styles.secondaryButtonText}>Retry</Text>
              </Pressable>
            </View>
          )}
          <View style={styles.composer}>
            <TextInput
              style={styles.composerInput}
              placeholder="Write a message"
              accessibilityLabel={'Message for ' + recipient}
              value={thread.draft}
              onChangeText={edit}
              editable={!thread.sending}
            />
            <Pressable
              accessibilityLabel={'Send to ' + recipient}
              accessibilityRole="button"
              style={[styles.sendButton, !canSend && styles.buttonDisabled]}
              onPress={send}
              disabled={!canSend}
            >
              {thread.sending ? (
                <ActivityIndicator color={colors.surface} />
              ) : (
                <Text style={styles.sendText}>➤</Text>
              )}
            </Pressable>
          </View>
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
  const request = useResource(
    userId,
    async () => (await getNotifications(token, userId)).data,
  );
  const items = request.data || [];
  return (
    <RouteScroll contentContainerStyle={styles.screenPad}>
      <Text style={styles.screenHeading}>Notifications</Text>
      <Text style={styles.screenSubheading}>
        Live activity from your Thinkers account.
      </Text>
      <RequestState state={request} subject="notifications" />
      {request.data &&
        (items.length ? (
          items.map((item, index) => {
            const actor = item.actorDetail;
            const id = item.actor_id || actor?.user_id || actor?._id;
            const name = actor?.fullName || 'Thinkers';
            const role = roleOf(actor?.role);
            return (
              <Pressable
                key={item._id || index}
                style={styles.notificationRow}
                disabled={!id}
                accessibilityLabel={id ? 'View profile of ' + name : undefined}
                onPress={() => id && onOpenProfile(id)}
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
                {!item.isRead && <View style={styles.unreadDot} />}
              </Pressable>
            );
          })
        ) : (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>You’re all caught up</Text>
            <Text style={styles.mutedText}>New activity will appear here.</Text>
          </View>
        ))}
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
  role,
  username,
  token,
  userId,
  ownUserId,
  onNavigate,
  onOpenProfilePosts,
  onOpenProfileCollection,
}: {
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
              followingBusy && styles.buttonDisabled,
            ]}
            onPress={follow}
          >
            <Text style={styles.primaryButtonText}>
              {following ? 'Following' : 'Follow'}
            </Text>
          </Pressable>
        )}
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
}: ListProps & {
  title: string;
  subtitle: string;
  emptyTitle: string;
  hint: string;
  load: () => Promise<RemotePost[]>;
}) {
  const activity = useActivity();
  const request = useResource(title, async () => {
    const started = activity.startRead();
    const result = await load();
    activity.accept(result, userId, started);
    return result;
  });
  const posts = useVisiblePosts(request.data || []);
  return (
    <RouteScroll contentContainerStyle={styles.screenPad}>
      <Text style={styles.screenHeading}>{title}</Text>
      <Text style={styles.screenSubheading}>{subtitle}</Text>
      <RequestState state={request} subject={title.toLowerCase()} />
      {request.data &&
        (posts.length ? (
          posts.map((post, index) => (
            <PostCard
              key={post._id || post.post_id || index}
              post={toPostCard(post, userId)}
              token={token}
              userId={userId}
              onOpenProfile={onOpenProfile}
            />
          ))
        ) : (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>{emptyTitle}</Text>
            <Text style={styles.mutedText}>{hint}</Text>
          </View>
        ))}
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
  const load = async () => {
    const request =
      section === 'Saved'
        ? getSavedPosts(token, viewerId, profileUserId)
        : section === 'Blogs'
        ? getPosts(token, viewerId, {
            ownerId: profileUserId,
            type: 'Blog',
            fromPage: 'profileBlogs',
          })
        : section === 'Photos'
        ? getPosts(token, viewerId, {
            ownerId: profileUserId,
            contentType: 'picture',
            fromPage: 'profilePhotos',
          })
        : section === 'Audio'
        ? getPosts(token, viewerId, {
            ownerId: profileUserId,
            contentType: 'audio',
            fromPage: 'profileAudios',
          })
        : section === 'Videos'
        ? getPosts(token, viewerId, {
            ownerId: profileUserId,
            contentType: 'video',
            fromPage: 'profileVideos',
          })
        : getPosts(token, viewerId, {
            ownerId: profileUserId,
            fromPage: 'profilePosts',
          });
    return (await request).posts;
  };
  return (
    <PostListScreen
      token={token}
      userId={viewerId}
      onOpenProfile={onOpenProfile}
      title={section}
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
  const request = useResource(profileUserId + '/' + section, async () => {
    const relation =
      section === 'Followings'
        ? 'following'
        : section === 'Followers'
        ? 'followers'
        : 'friends';
    const rows = await getConnections(token, profileUserId, relation);
    return Promise.all(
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
  });
  return (
    <RouteScroll contentContainerStyle={styles.screenPad}>
      <Text style={styles.screenHeading}>{section}</Text>
      <RequestState state={request} subject={section.toLowerCase()} />
      {request.data?.map(person => (
        <Pressable
          key={person.id}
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
      ))}
      {request.data?.length === 0 && (
        <Text style={styles.emptyTitle}>
          No {section.toLowerCase()} available
        </Text>
      )}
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
  const request = useResource(profileUserId, async () => {
    const result = await getUserTags(token, profileUserId);
    if (!Array.isArray(result.received) || !Array.isArray(result.sent))
      throw new Error('Tag lists unavailable.');
    return result;
  });
  const tags = request.data?.[direction];
  const received = direction === 'received';
  return (
    <RouteScroll contentContainerStyle={styles.screenPad}>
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
      <RequestState state={request} subject="tags" />
      {tags?.length === 0 && (
        <Text style={styles.emptyTitle}>No {direction} tags</Text>
      )}
      {tags?.map(tag => (
        <TagRow
          key={tag._id}
          tag={tag}
          token={token}
          viewerId={viewerId}
          received={received}
          owner={profileUserId === viewerId}
          onOpenProfile={onOpenProfile}
        />
      ))}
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
  const [read, setRead] = useRouteState('read-' + tag._id, !!tag.isRead);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  async function markRead() {
    if (!owner || !received || pending.current || read) return;
    pending.current = true;
    setBusy(true);
    try {
      const result = await markTagRead(token, viewerId, tag._id);
      if (result?.status !== 'success')
        throw new Error('Could not confirm this update.');
      setRead(true);
    } catch {
      Alert.alert('Unable to mark as read', 'Please try again.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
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
      <LinkedPostText
        text={tag.post.content || tag.post.title || 'Tagged post'}
      />
      {tag.post.metadata?.media?.filename &&
        tag.post.contentType === 'picture' && (
          <Image
            source={{ uri: mediaUrl(tag.post.metadata.media.filename) }}
            style={styles.remoteImage}
          />
        )}
      {received && owner && (
        <Text style={styles.mutedText}>{read ? 'Read' : 'Unread'}</Text>
      )}
      {received && owner && !read && (
        <Pressable
          accessibilityRole="button"
          disabled={busy}
          onPress={markRead}
          style={styles.secondaryButton}
        >
          <Text style={styles.secondaryButtonText}>Mark as read</Text>
        </Pressable>
      )}
    </View>
  );
}

function LiveVideoScreen(props: ListProps) {
  return (
    <PostListScreen
      {...props}
      title="Thinkers Video"
      subtitle="Real videos shared by the Thinkers community."
      emptyTitle="No videos available"
      hint="Published videos will appear here."
      load={async () =>
        (
          await getPosts(props.token, props.userId, {
            contentType: 'video',
            fromPage: 'profileVideos',
          })
        ).posts
      }
    />
  );
}
function LiveMediaScreen(props: ListProps) {
  return (
    <PostListScreen
      {...props}
      title="Photos / Audio"
      subtitle="Real photos and audio shared by the Thinkers community."
      emptyTitle="No media available"
      hint="Published photos and audio will appear here."
      load={async () => {
        const [photos, audio] = await Promise.all(
          ['picture', 'audio'].map(contentType =>
            getPosts(props.token, props.userId, { contentType }),
          ),
        );
        return [...photos.posts, ...audio.posts];
      }}
    />
  );
}
function LiveBlogScreen(props: ListProps) {
  return (
    <PostListScreen
      {...props}
      title="Blog Articles"
      subtitle="Real long-form ideas, research, and opportunities."
      emptyTitle="No articles available"
      hint="Published blogs and articles will appear here."
      load={async () => {
        const [blogs, articles] = await Promise.all(
          ['Blog', 'Article'].map(type =>
            getPosts(props.token, props.userId, { type }),
          ),
        );
        return [...blogs.posts, ...articles.posts];
      }}
    />
  );
}
function publicName(user: { fullName?: string; username?: string }) {
  return user.fullName && user.fullName !== user.username
    ? user.fullName
    : 'Thinkers member';
}
function ActionUsersModal({
  visible,
  postId,
  token,
  action,
  onClose,
  onOpenProfile,
}: {
  visible: boolean;
  postId?: string;
  token: string;
  action: 'spread' | 'salute' | 'hate' | 'saved';
  onClose: () => void;
  onOpenProfile?: (id: string) => void;
}) {
  const request = useResource(
    postId + '/' + action,
    async () => (await getActionUsers(token, postId!, action)).users,
    0,
    visible && !!postId,
  );
  const users = request.data || [];
  const insets = useSafeAreaInsets();
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <View style={styles.actionUsersBackdrop}>
        <View
          style={[
            styles.actionUsersPanel,
            { paddingBottom: insets.bottom + 18 },
          ]}
        >
          <View style={styles.actionUsersHeader}>
            <Text style={styles.sectionTitle}>
              People who{' '}
              {action === 'spread'
                ? 'spread'
                : action === 'salute'
                ? 'saluted'
                : action === 'hate'
                ? 'hated'
                : 'saved'}{' '}
              this post
            </Text>
            <Pressable
              style={styles.actionUsersClose}
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Close spread users"
            >
              <Text style={styles.actionUsersCloseText}>×</Text>
            </Pressable>
          </View>
          <RequestState state={request} subject="people" />
          {request.data?.length === 0 && (
            <Text style={styles.mutedText}>No people to show.</Text>
          )}
          <ScrollView>
            {users.map(user => (
              <Pressable
                key={user.user_id}
                accessibilityLabel={'View profile of ' + publicName(user)}
                style={styles.actionUserRow}
                onPress={() => {
                  onClose();
                  onOpenProfile?.(user.user_id);
                }}
              >
                <Avatar
                  memberId={user.user_id}
                  name={publicName(user)}
                  role={(user.user_role || user.role || 'Socializer') as Role}
                  profilePicture={user.profilePicture}
                />
                <View>
                  <Text style={styles.postName}>{publicName(user)}</Text>
                  <Text style={styles.mutedText}>
                    {roleInitial(
                      (user.user_role || user.role || 'Socializer') as Role,
                    )}{' '}
                    · {user.user_role || user.role || 'Socializer'}
                  </Text>
                </View>
              </Pressable>
            ))}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

function MediaViewer({
  visible,
  uri,
  onClose,
}: {
  visible: boolean;
  uri: string;
  onClose: () => void;
}) {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    if (!visible) setScale(1);
  }, [visible]);
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={styles.mediaViewer}>
        <Pressable
          style={styles.mediaViewerClose}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close image viewer"
        >
          <Text style={styles.mediaViewerCloseText}>×</Text>
        </Pressable>
        <ScrollView
          contentContainerStyle={styles.mediaViewerScroll}
          maximumZoomScale={3}
          minimumZoomScale={1}
          centerContent
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
        >
          <Image
            source={{ uri }}
            style={[styles.mediaViewerImage, { transform: [{ scale }] }]}
            resizeMode="contain"
          />
        </ScrollView>
        <View style={styles.zoomControls}>
          <Pressable
            style={styles.zoomButton}
            onPress={() => setScale(value => Math.min(3, value + 0.5))}
          >
            <Text style={styles.zoomButtonText}>＋</Text>
          </Pressable>
          <Text style={styles.zoomLabel}>{Math.round(scale * 100)}%</Text>
          <Pressable
            style={styles.zoomButton}
            onPress={() => setScale(value => Math.max(1, value - 0.5))}
          >
            <Text style={styles.zoomButtonText}>－</Text>
          </Pressable>
          <Pressable style={styles.zoomReset} onPress={() => setScale(1)}>
            <Text style={styles.zoomResetText}>Reset</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

function LiveSettingsScreen({
  token,
  userId,
}: {
  token: string;
  userId: string;
}) {
  const request = useResource(userId, () => getPrivacy(token, userId));
  return (
    <RouteScroll contentContainerStyle={styles.screenPad}>
      <Text style={styles.screenHeading}>Settings</Text>
      <Text style={styles.screenSubheading}>
        Privacy, security, notifications, language, and account controls.
      </Text>
      <View style={styles.card}>
        <Text style={styles.postName}>Privacy settings</Text>
        <RequestState state={request} subject="privacy settings" />
        {request.data && (
          <Text style={styles.mutedText}>
            Your privacy settings are connected to your Thinkers account.
          </Text>
        )}
      </View>
      <View style={styles.card}>
        <Text style={styles.postName}>Security</Text>
        <Text style={styles.mutedText}>
          Your saved sign-in is protected by your device.
        </Text>
      </View>
      <View style={styles.card}>
        <Text style={styles.postName}>Application</Text>
        <Text style={styles.mutedText}>ThinkerSocial · Production API</Text>
      </View>
    </RouteScroll>
  );
}

function SimpleScreen({title, text}: {title: string; text: string}) { return <View style={styles.emptyState}><Text style={styles.screenHeading}>{title}</Text><Text style={styles.mutedText}>{text}</Text></View>; }

function BottomNav({screen, onNavigate}: {screen: Screen; onNavigate: (screen: Screen) => void}) { const items: Array<{screen: Screen; label: string; icon: string}> = [{screen: 'home', label: 'Home', icon: '⌂'}, {screen: 'search', label: 'Search', icon: '⌕'}, {screen: 'create', label: 'Create', icon: '+'}, {screen: 'messages', label: 'Messages', icon: '✉'}, {screen: 'notifications', label: 'Alerts', icon: '♧'}, {screen: 'profile', label: 'Profile', icon: '◯'}]; return <View style={styles.bottomNav}>{items.map(item => <Pressable key={item.screen} style={styles.bottomItem} onPress={() => onNavigate(item.screen)}><Text style={[styles.bottomIcon, screen === item.screen && styles.bottomActive]}>{item.icon}</Text><Text style={[styles.bottomLabel, screen === item.screen && styles.bottomActive]}>{item.label}</Text></Pressable>)}</View>; }

function Drawer({onSelf,role, profilePicture, selected, onClose, onNavigate, onLogout}: {onSelf:()=>void;role: Role; profilePicture?: string | null; selected: Screen; onClose: () => void; onNavigate: (screen: Screen) => void; onLogout: () => void}) { return <View style={styles.drawerOverlay}><Pressable style={styles.drawerScrim} onPress={onClose} /><View style={styles.drawer}><View style={styles.drawerHeader}><Pressable accessibilityRole="button" accessibilityLabel="View my profile" onPress={onSelf}><Avatar name="You" role={role} profilePicture={profilePicture} small /></Pressable><View><Text style={styles.drawerTitle}>Thinkers</Text><Text style={[styles.drawerRole, {color: colors.roles[role]}]}>{roleInitial(role)} · {role}</Text></View><Pressable onPress={onClose}><Text style={styles.close}>×</Text></Pressable></View><ScrollView>{menuItems.map(item => <Pressable key={item.screen} style={[styles.drawerItem, selected === item.screen && styles.drawerItemActive]} onPress={() => onNavigate(item.screen)}><Text style={styles.drawerIcon}>{item.icon}</Text><Text style={styles.drawerLabel}>{item.label}</Text></Pressable>)}<Pressable style={styles.drawerItem} onPress={onLogout}><Text style={styles.drawerIcon}>↪</Text><Text style={styles.drawerLabel}>Logout</Text></Pressable></ScrollView></View></View>; }

function RolePill({role, active, onPress}: {role: Role; active: boolean; onPress: () => void}) { return <Pressable onPress={onPress} style={[styles.rolePill, active && {borderColor: colors.roles[role], backgroundColor: `${colors.roles[role]}18`}]}><Text style={[styles.rolePillText, active && {color: colors.roles[role]}]}>{role}</Text></Pressable>; }
function Field({label, value, onChangeText, placeholder, secureTextEntry, keyboardType}: {label: string; value: string; onChangeText: (value: string) => void; placeholder: string; secureTextEntry?: boolean; keyboardType?: 'default' | 'email-address'}) { return <View><Text style={styles.fieldLabel}>{label}</Text><TextInput style={styles.input} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#98A2B3" secureTextEntry={secureTextEntry} keyboardType={keyboardType} autoCapitalize="none" /></View>; }

const styles = StyleSheet.create({
  reactionTarget: {minHeight: 44, justifyContent: 'center'},
  complimentComposer: {marginTop: 12},
  complimentButtons: {flexDirection:'row',alignItems:'center',justifyContent:'flex-end',columnGap:14},
  replyButton: {minHeight:44,justifyContent:'center',alignSelf:'flex-start'},
  complimentReply: {marginLeft:16,paddingLeft:10,borderLeftWidth:2,borderLeftColor:colors.border,marginTop:8},
  complimentError: {color:colors.danger,fontSize:14,marginTop:6},
  avatarRing: {borderWidth: 2},
  avatarNoRing: {borderWidth: 0},
  searchResultText: {marginLeft: 48, marginTop: -38},
  selectedContact: {borderColor: colors.primary, backgroundColor: '#EEF0FF'},
  messageFooter: {backgroundColor: colors.surface, paddingTop: 8, paddingHorizontal: 14, borderTopWidth: 1, borderTopColor: colors.border},
  retryRow: {flexDirection: 'row', alignItems: 'center', gap: 8},
  retryButton: {paddingVertical: 12, paddingHorizontal: 14},

  profileFieldImage: {width: 180, height: 120, borderRadius: 10, backgroundColor: '#EEF0F6', marginVertical: 6},
  profileTabsTitle: {fontSize: 16, fontWeight: '900', color: colors.navy, marginBottom: 3}, profileTabsHint: {fontSize: 11, color: colors.muted, marginBottom: 8},
  actionMenu: {backgroundColor: colors.background, borderRadius: 10, padding: 10, marginBottom: 10, borderWidth: 1, borderColor: colors.border}, menuAction: {fontSize: 13, color: colors.primary, fontWeight: '800', paddingVertical: 8}, tagInput: {backgroundColor: colors.surface, borderRadius: 8, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, height: 40, color: colors.text, marginTop: 6},
  safeArea: {flex: 1, backgroundColor: colors.background}, appRoot: {flex: 1, backgroundColor: colors.background}, content: {flex: 1}, flex: {flex: 1}, loadingScreen: {flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24}, loadingIndicator: {marginVertical: 18},
  header: {height: 68, backgroundColor: colors.primary, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', gap: 14}, headerBrand: {fontSize: 21, fontWeight: '800', color: colors.surface}, headerRole: {fontSize: 11, fontWeight: '700', marginTop: 2}, headerIcon: {fontSize: 25, color: colors.surface}, headerActions: {marginLeft: 'auto', flexDirection: 'row', gap: 18},
  contentType: {paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border}, contentTypeActive: {backgroundColor: colors.primary, borderColor: colors.primary}, contentTypeText: {color: colors.text, fontWeight: '700', fontSize: 12}, contentTypeTextActive: {color: colors.surface, fontWeight: '700', fontSize: 12},
  screenPad: {padding: 18, paddingBottom: 28}, eyebrow: {fontSize: 11, fontWeight: '800', letterSpacing: 1, color: colors.muted}, screenHeading: {fontSize: 25, fontWeight: '800', color: colors.navy, marginTop: 4}, screenSubheading: {fontSize: 14, color: colors.muted, lineHeight: 20, marginTop: 6, marginBottom: 16}, sectionTitle: {fontSize: 18, fontWeight: '800', color: colors.navy, marginTop: 20, marginBottom: 10}, sectionHint: {fontSize: 12, color: colors.muted, marginBottom: 12}, greetingRow: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16}, roleBadge: {paddingHorizontal: 10, paddingVertical: 7, borderRadius: 99}, roleBadgeText: {fontSize: 12, fontWeight: '800'},
  createPrompt: {backgroundColor: colors.surface, borderRadius: 16, padding: 12, flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: colors.border, marginBottom: 16}, avatar: {width: 38, height: 38, borderRadius: 19, backgroundColor: '#E9ECFF', justifyContent: 'center', alignItems: 'center', marginRight: 10}, avatarImage: {width: '100%', height: '100%', borderRadius: 19}, avatarImageSmall: {width: '100%', height: '100%', borderRadius: 22}, avatarText: {fontSize: 16, color: colors.primary, fontWeight: '800'}, promptText: {flex: 1, color: colors.muted, fontSize: 13}, addText: {fontSize: 25, color: colors.primary}, tabRow: {flexDirection: 'row', gap: 7, marginBottom: 8}, feedTab: {paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: '#EEF0F6'}, feedTabActive: {backgroundColor: colors.primary}, feedTabText: {fontSize: 11, color: colors.text, fontWeight: '700'}, feedTabTextActive: {color: colors.surface},
  card: {backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.border}, postHeaderRow: {flexDirection: 'row', alignItems: 'center', marginBottom: 10}, postHeader: {flexDirection: 'row', alignItems: 'center'}, postHeaderAuthor: {flex: 1, minWidth: 0}, postName: {fontSize: 14, fontWeight: '800', color: colors.navy}, postMeta: {fontSize: 11, color: colors.muted, marginTop: 3}, postTypeLabel: {fontSize: 11, color: colors.primary, fontWeight: '800', marginTop: 3}, moreButton: {marginLeft: 6, paddingHorizontal: 2, paddingVertical: 4, width: 30, alignItems: 'center', justifyContent: 'center'}, more: {color: colors.muted, fontWeight: '800', letterSpacing: 1}, postText: {fontSize: 14, color: colors.text, lineHeight: 20}, postLink: {color: colors.primary, textDecorationLine: 'underline'}, readMore: {color: colors.primary, fontWeight: '800', fontSize: 12, marginTop: 6}, actionRow: {flexDirection: 'row', alignItems:'center',flexWrap:'wrap',columnGap:10,justifyContent: 'space-between', marginTop: 14, paddingTop: 4, borderTopWidth: 1, borderTopColor: '#F0F1F4'}, action: {fontSize: 12, color: colors.muted, fontWeight: '700'}, commentBox: {marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border}, commentInput: {backgroundColor: colors.background, borderRadius: 10, paddingHorizontal: 12, minHeight: 42, color: colors.text}, commentButton: {alignSelf: 'flex-end', backgroundColor: colors.primary, borderRadius: 9, paddingHorizontal: 16, paddingVertical: 9, marginTop: 7}, commentButtonText: {color: colors.surface, fontWeight: '800'}, commentText: {fontSize: 12, color: colors.text, lineHeight: 17, marginTop: 9}, commentAuthor: {fontWeight: '800', color: colors.navy}, profileDataCard: {backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 14, marginTop: 14}, profileDataRow: {flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border}, profileDataLabel: {fontSize: 12, color: colors.muted, fontWeight: '700'}, profileDataValue: {fontSize: 12, color: colors.text, maxWidth: '58%', textAlign: 'right'}, profileDataValueWide: {fontSize: 13, color: colors.text, lineHeight: 19}, profileTabsCard: {backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, marginTop: 14}, profileTabRow: {gap: 8, paddingVertical: 4}, profileTabButton: {paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, backgroundColor: '#EEF0F6'}, profileTabButtonActive: {backgroundColor: colors.primary}, profileTabButtonText: {fontSize: 11, color: colors.text, fontWeight: '700'}, profileTabButtonTextActive: {color: colors.surface}, profileTabLoader: {marginVertical: 22}, profileTabData: {marginTop: 10}, profileFieldBlock: {paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.border}, profileFieldInput: {backgroundColor: colors.background, borderRadius: 9, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, minHeight: 42, marginTop: 5, color: colors.text}, editProfileImage: {alignItems: 'center', marginVertical: 10}, mediaPlaceholder: {height: 130, backgroundColor: '#DDE5F8', borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginTop: 12}, remoteImage: {width: '100%', height: 220, borderRadius: 12, marginTop: 12, backgroundColor: '#EEF0F6'}, mediaViewer: {flex: 1, backgroundColor: 'rgba(0,0,0,0.96)'}, mediaViewerScroll: {flexGrow: 1, justifyContent: 'center', alignItems: 'center'}, mediaViewerImage: {width: 360, height: 520}, mediaViewerClose: {position: 'absolute', zIndex: 2, top: 18, right: 18, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center'}, mediaViewerCloseText: {fontSize: 32, lineHeight: 36, color: colors.surface, fontWeight: '300'}, zoomControls: {position: 'absolute', bottom: 24, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 24, padding: 6}, zoomButton: {width: 38, height: 38, borderRadius: 19, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center'}, zoomButtonText: {fontSize: 24, lineHeight: 27, color: colors.navy}, zoomLabel: {minWidth: 48, textAlign: 'center', color: colors.surface, fontWeight: '800'}, zoomReset: {paddingHorizontal: 10, paddingVertical: 9}, zoomResetText: {color: colors.surface, fontWeight: '800'}, remoteVideo: {width: '100%', height: 220, borderRadius: 12, marginTop: 12, backgroundColor: '#101828'}, audioPlayer: {width: '100%', height: 64, marginTop: 12, backgroundColor: '#EEF0F6'}, videoLarge: {height: 190, backgroundColor: '#CBD5F4', borderRadius: 16, justifyContent: 'center', alignItems: 'center', marginVertical: 14}, playCircle: {fontSize: 34, color: colors.primary}, mediaText: {fontSize: 12, color: colors.navy, fontWeight: '800', marginTop: 6}, blogPreview: {backgroundColor: '#FFF6E9', padding: 12, borderRadius: 12, marginTop: 12}, blogTitle: {fontSize: 14, color: colors.navy, fontWeight: '800'}, blogText: {fontSize: 12, color: colors.muted, marginTop: 4},
  searchInput: {backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, height: 46, color: colors.text, marginBottom: 18}, input: {backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 13, minHeight: 46, color: colors.text, marginBottom: 14}, multiline: {minHeight: 120, paddingTop: 12}, fieldLabel: {fontSize: 12, fontWeight: '800', color: colors.navy, marginBottom: 7, marginTop: 8}, chipRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10}, chip: {backgroundColor: '#EEF0F6', borderRadius: 99, paddingHorizontal: 11, paddingVertical: 8, fontSize: 11, color: colors.text, fontWeight: '700'}, filterCard: {backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 13, gap: 13}, filterText: {fontSize: 13, color: colors.text}, buttonRow: {flexDirection: 'row', gap: 10, marginTop: 8}, primaryButtonSmall: {flex: 1, backgroundColor: colors.action, paddingVertical: 14, borderRadius: 12, alignItems: 'center'}, secondaryButton: {borderWidth: 1, borderColor: colors.primary, paddingVertical: 13, borderRadius: 12, alignItems: 'center', paddingHorizontal: 20}, secondaryButtonText: {color: colors.primary, fontWeight: '800'}, infoBox: {backgroundColor: '#E8F2FF', padding: 12, borderRadius: 12, marginBottom: 8}, infoText: {fontSize: 12, color: colors.navy, lineHeight: 18},
  groupTitle: {fontSize: 13, fontWeight: '800', color: colors.navy, paddingVertical: 10}, messageRow: {backgroundColor: colors.surface, borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'center', marginBottom: 8, borderWidth: 1, borderColor: colors.border}, onlineDot: {position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: colors.success, bottom: 0, right: 1, borderWidth: 2, borderColor: colors.surface}, mutedText: {fontSize: 12, color: colors.muted, lineHeight: 18}, composer: {paddingVertical: 10, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center'}, composerInput: {flex: 1, backgroundColor: colors.background, borderRadius: 22, paddingHorizontal: 15, height: 44, color: colors.text}, sendButton: {width: 42, height: 42, borderRadius: 21, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center', marginLeft: 8}, sendText: {color: colors.surface, fontSize: 18},
  notificationRow: {backgroundColor: colors.surface, borderRadius: 14, padding: 13, flexDirection: 'row', alignItems: 'center', marginBottom: 8, borderWidth: 1, borderColor: colors.border}, notificationIcon: {fontSize: 22, color: colors.primary, marginRight: 12}, unreadDot: {width: 8, height: 8, borderRadius: 4, backgroundColor: colors.action}, emptyState: {padding: 26, alignItems: 'center', justifyContent: 'center', flex: 1}, emptyTitle: {fontSize: 18, fontWeight: '800', color: colors.navy, marginBottom: 6},
  profileHero: {backgroundColor: colors.surface, borderRadius: 18, alignItems: 'center', padding: 20, borderWidth: 1, borderColor: colors.border}, profileAvatar: {width: 88, height: 88, borderRadius: 44, borderWidth: 4, backgroundColor: '#EEF0FF', justifyContent: 'center', alignItems: 'center', marginBottom: 10}, profileAvatarImage: {width: '100%', height: '100%', borderRadius: 44}, profileAvatarText: {fontSize: 32, color: colors.primary, fontWeight: '800'}, profileGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 9}, profileItem: {width: '48%', backgroundColor: colors.surface, borderRadius: 14, padding: 13, borderWidth: 1, borderColor: colors.border}, profileItemIcon: {fontSize: 20, color: colors.primary}, profileItemText: {fontSize: 13, color: colors.navy, fontWeight: '800', marginTop: 5, marginBottom: 3}, upgradeCard: {backgroundColor: '#E9ECFF', padding: 16, borderRadius: 16, marginTop: 16, marginBottom: 14}, upgradeTitle: {fontSize: 16, color: colors.primaryDark, fontWeight: '800', marginBottom: 4}, mediaGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 10}, mediaTile: {width: '48%', backgroundColor: colors.surface, borderRadius: 14, padding: 18, borderWidth: 1, borderColor: colors.border, minHeight: 130}, mediaTileIcon: {fontSize: 30, color: colors.primary, marginBottom: 14},
  loadMoreButton: {alignSelf: 'center', backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 24, paddingVertical: 12, marginVertical: 10}, loadMoreText: {color: colors.surface, fontWeight: '800'}, spreadAction: {flexDirection: 'row', alignItems: 'center', gap: 3}, actionCount: {fontSize: 12, color: colors.primary, fontWeight: '800', paddingHorizontal: 3}, actionUsersBackdrop: {flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end'}, actionUsersPanel: {maxHeight: '72%', backgroundColor: colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18}, actionUsersHeader: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}, actionUsersClose: {width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center'}, actionUsersCloseText: {fontSize: 28, lineHeight: 31, color: colors.surface, fontWeight: '300'}, actionUserRow: {flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.border},
  bottomNav: {height: 70, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center'}, bottomItem: {alignItems: 'center', minWidth: 45}, bottomIcon: {fontSize: 20, color: colors.muted, marginBottom: 3}, bottomLabel: {fontSize: 10, color: colors.muted, fontWeight: '700'}, bottomActive: {color: colors.primary, fontWeight: '900'},
  drawerOverlay: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', zIndex: 20}, drawerScrim: {flex: 1, backgroundColor: 'rgba(0,0,0,0.35)'}, drawer: {width: '82%', backgroundColor: colors.surface, paddingTop: 24, paddingHorizontal: 16, elevation: 8}, drawerHeader: {flexDirection: 'row', alignItems: 'center', paddingBottom: 18, borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: 8}, profileAvatarSmall: {width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginRight: 10}, drawerTitle: {fontSize: 18, fontWeight: '800', color: colors.navy}, drawerRole: {fontSize: 11, fontWeight: '800', marginTop: 2}, close: {fontSize: 26, color: colors.muted, marginLeft: 'auto'}, drawerItem: {flexDirection: 'row', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 10, borderRadius: 10}, drawerItemActive: {backgroundColor: '#EEF0FF'}, drawerIcon: {width: 28, fontSize: 19, color: colors.primary}, drawerLabel: {fontSize: 14, color: colors.navy, fontWeight: '700'},
  authRoot: {flex: 1, backgroundColor: colors.background}, authScroll: {padding: 22, paddingTop: 42, alignItems: 'stretch'}, logoImage: {alignSelf: 'center', width: 190, height: 82, marginBottom: 8}, brand: {fontSize: 30, color: colors.navy, fontWeight: '900', textAlign: 'center', marginTop: 4}, authWelcome: {fontSize: 14, color: colors.muted, textAlign: 'center', marginTop: 6, marginBottom: 22}, authCard: {backgroundColor: colors.surface, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: colors.border}, title: {fontSize: 24, color: colors.navy, fontWeight: '800', marginBottom: 10}, primaryButton: {backgroundColor: colors.action, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 6, marginBottom: 10}, buttonDisabled: {opacity: 0.65}, primaryButtonText: {color: colors.surface, fontSize: 14, fontWeight: '800'}, linkText: {color: colors.primary, fontWeight: '800', textAlign: 'center', paddingVertical: 8}, switchText: {color: colors.navy, textAlign: 'center', fontWeight: '700', marginTop: 10}, roleRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4}, rolePill: {borderWidth: 1, borderColor: colors.border, borderRadius: 99, paddingHorizontal: 11, paddingVertical: 9, backgroundColor: colors.surface}, rolePillText: {fontSize: 11, color: colors.text, fontWeight: '700'}, roleDescription: {fontSize: 12, color: colors.muted, lineHeight: 18, marginBottom: 6}, authFooter: {fontSize: 11, color: colors.muted, textAlign: 'center', marginTop: 18},
});

function App() {
  return <SafeAreaProvider><AppContent /></SafeAreaProvider>;
}

export default App;
