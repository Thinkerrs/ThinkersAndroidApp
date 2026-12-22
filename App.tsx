import React, {useCallback, useEffect, useState} from 'react';
import {
  Alert,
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
import {SafeAreaProvider, SafeAreaView, useSafeAreaInsets} from 'react-native-safe-area-context';
import Video from 'react-native-video';
import {launchImageLibrary} from 'react-native-image-picker';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {colors, roleCopy, Role} from './src/theme';
import {FeedTab, Screen} from './src/types';
import {ApiError, Session, login, logout, restoreSession} from './src/auth';
import {getFeed, getPosts, getRelationIds, getSavedPosts, getActionUsers, RemotePost, searchUsers, getNotifications, getStats, getPrivacy, getUserDetail, getProfile, getProfileTab, uploadProfileImage, getPostComments, addPostComment, toggleSalute, toggleSave, toggleSpread, toggleFollow, getFollowStatus, createPost, reportPost, deletePost, updatePostVisibility, tagPost} from './src/api';
import {mediaUrl} from './src/config';
import {useProfileEditor} from './src/useProfileEditor';
import {useMessageThreads} from './src/useMessageThreads';
import {connectThinkerSocket} from './src/socket';

type AuthMode = 'login' | 'register';

const roles: Role[] = ['Socializer', 'Researcher', 'Investor'];

type CardPost = {postId?: string; ownerId?: string; displayOwnerId?: string; name: string; role: Role; time: string; text: string; type: 'Text' | 'Video' | 'Blog'; postLabel: string; contentType?: string; mediaFilename?: string; profilePicture?: string | null; visibility?: string; originalOwnerId?: string; originalName?: string; originalRole?: Role; originalProfilePicture?: string | null; salutes: number; hates: number; compliments: number; spreads: number; saves: number; tags: number; saluted: boolean; hated: boolean; spread: boolean; saved: boolean};

const menuItems: Array<{screen: Screen; label: string; icon: string}> = [
  {screen: 'home', label: 'Home', icon: '⌂'},
  {screen: 'search', label: 'Search', icon: '⌕'},
  {screen: 'blog', label: 'Blog Articles', icon: '▤'},
  {screen: 'video', label: 'Thinkers Video', icon: '▶'},
  {screen: 'media', label: 'Photos / Audio', icon: '◉'},
  {screen: 'messages', label: 'Messages', icon: '✉'},
  {screen: 'notifications', label: 'Notifications', icon: '♧'},
  {screen: 'profile', label: 'Profile', icon: '◯'},
  {screen: 'settings', label: 'Settings', icon: '⚙'},
  {screen: 'help', label: 'Help', icon: '?'},
  {screen: 'emergency', label: 'Emergency Services', icon: '⚠'},
];

function AppContent() {
  const [authMode, setAuthMode] = useState<AuthMode>('login');
  const [selectedRole, setSelectedRole] = useState<Role>('Socializer');
  const [screen, setScreen] = useState<Screen>('home');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [profileUserId, setProfileUserId] = useState<string | undefined>();
  const [profilePostsUserId, setProfilePostsUserId] = useState<string | undefined>();
  const [profileCollection, setProfileCollection] = useState('Posts');
  const navigate = (next: Screen) => { if (next === 'profile') setProfileUserId(undefined); setScreen(next); };

  useEffect(() => {
    restoreSession()
      .then(restored => {
        setSession(restored);
        if (restored) setSelectedRole(restored.role);
        if (restored) getUserDetail(restored.token, restored.userId).then(detail => {
          const picture = detail.user?.profilePicture;
          if (picture) setSession(current => current ? {...current, profilePicture: picture} : current);
        }).catch(() => undefined);
      })
      .finally(() => setSessionLoading(false));
  }, []);

  useEffect(() => {
    if (!session) return undefined;
    const socket = connectThinkerSocket(session.token, session.userId);
    socket.on('connect_error', () => undefined);
    return () => { socket.disconnect(); };
  }, [session]);

  if (sessionLoading) return <LoadingScreen />;

  if (!session) {
    return (
      <AuthScreen
        mode={authMode}
        role={selectedRole}
        setMode={setAuthMode}
        setRole={setSelectedRole}
        onComplete={(nextSession) => {
          setSession(nextSession);
          setSelectedRole(nextSession.role);
          setProfileUserId(undefined);
          setScreen('home');
        }}
      />
    );
  }

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.appRoot}>
        <Header role={session.role} onMenu={() => setDrawerOpen(true)} onSearch={() => navigate('search')} onNotifications={() => navigate('notifications')} />
        <View style={styles.content}>
          <MainScreen screen={screen} role={session.role} username={session.username} session={session} profileUserId={profileUserId} profilePostsUserId={profilePostsUserId} profileCollection={profileCollection} onNavigate={navigate} onOpenProfile={(id) => { setProfileUserId(id); setScreen('profile'); }} onOpenProfilePosts={(id) => { setProfilePostsUserId(id); setScreen('profilePosts'); }} onOpenProfileCollection={(id, section) => { setProfilePostsUserId(id); setProfileCollection(section); setScreen('profileCollection'); }} />
        </View>
        <BottomNav screen={screen} onNavigate={navigate} />
        {drawerOpen && (
          <Drawer
            role={session.role}
            profilePicture={session.profilePicture}
            selected={screen}
            onClose={() => setDrawerOpen(false)}
            onNavigate={(next) => {
              setDrawerOpen(false);
              navigate(next);
            }}
            onLogout={async () => {
              setDrawerOpen(false);
              await logout(session);
              setSession(null);
              setAuthMode('login');
            }}
          />
        )}
      </View>
    </SafeAreaView>
  );
}

function LoadingScreen() {
  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.loadingScreen}>
        <Image source={require('./assets/ThinkersLogo.jpg')} style={styles.logoImage} resizeMode="contain" accessibilityLabel="Thinkers logo" />
        <Text style={styles.brand}>ThinkerSocial</Text>
        <ActivityIndicator color={colors.primary} style={styles.loadingIndicator} />
        <Text style={styles.mutedText}>Restoring your secure session…</Text>
      </View>
    </SafeAreaView>
  );
}

function AuthScreen({mode, role, setMode, setRole, onComplete}: {mode: AuthMode; role: Role; setMode: (mode: AuthMode) => void; setRole: (role: Role) => void; onComplete: (session: Session) => void}) {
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
      Alert.alert('Missing details', 'Enter your email or username and password.');
      return;
    }
    if (mode === 'register') {
      Alert.alert('Registration verification required', 'New accounts require email OTP verification and a phone number. That secure registration flow is being connected next.');
      return;
    }
    setSubmitting(true);
    try {
      const nextSession = await login(identifier.trim(), password);
      onComplete(nextSession);
    } catch (error) {
      const message = error instanceof ApiError || error instanceof Error ? error.message : 'Unable to connect to ThinkerSocial.';
      Alert.alert('Login failed', message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView style={styles.authRoot} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.authScroll} keyboardShouldPersistTaps="handled">
          <Image source={require('./assets/ThinkersLogo.jpg')} style={styles.logoImage} resizeMode="contain" accessibilityLabel="Thinkers logo" />
          <Text style={styles.brand}>Thinkers</Text>
          <Text style={styles.authWelcome}>Welcome to the world of Thinkers</Text>
          <View style={styles.authCard}>
            <Text style={styles.title}>{mode === 'login' ? 'Login' : 'Create new account'}</Text>
            {mode === 'register' && <Field label="Full name" value={name} onChangeText={setName} placeholder="Your full name" />}
            <Field label={mode === 'login' ? 'Email or username' : 'Username'} value={identifier} onChangeText={setIdentifier} placeholder={mode === 'login' ? 'Enter email or username' : 'Choose a username'} />
            {mode === 'register' && <Field label="Email" value={email} onChangeText={setEmail} placeholder="you@example.com" keyboardType="email-address" />}
            <Field label="Password" value={password} onChangeText={setPassword} placeholder="Enter password" secureTextEntry />
            {mode === 'register' && <Field label="Country" value={country} onChangeText={setCountry} placeholder="Country" />}
            {mode === 'register' && (
              <>
                <Text style={styles.fieldLabel}>Choose your role</Text>
                <View style={styles.roleRow}>
                  {roles.map(item => <RolePill key={item} role={item} active={item === role} onPress={() => setRole(item)} />)}
                </View>
                <Text style={styles.roleDescription}>{roleCopy[role].tagline} {roleCopy[role].description}</Text>
                {role === 'Researcher' && <Field label="Area of research" value={researchArea} onChangeText={setResearchArea} placeholder="Technology, health, education..." />}
                {role === 'Investor' && <Field label="Investment range" value={investmentRange} onChangeText={setInvestmentRange} placeholder="Select amount range" />}
              </>
            )}
            <Pressable style={[styles.primaryButton, submitting && styles.buttonDisabled]} onPress={submit} disabled={submitting}>
              {submitting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.primaryButtonText}>{mode === 'login' ? 'Login' : 'Register'}</Text>}
            </Pressable>
            {mode === 'login' && <Pressable onPress={() => Alert.alert('Password recovery', 'We will send a secure recovery link to your registered email.')}><Text style={styles.linkText}>Forgot password?</Text></Pressable>}
            <Pressable onPress={() => setMode(mode === 'login' ? 'register' : 'login')}><Text style={styles.switchText}>{mode === 'login' ? 'Create a new account' : 'Already have an account? Login'}</Text></Pressable>
          </View>
          <Text style={styles.authFooter}>Terms & Conditions  ·  Privacy  ·  Help</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

function Header({role, onMenu, onSearch, onNotifications}: {role: Role; onMenu: () => void; onSearch: () => void; onNotifications: () => void}) {
  return <View style={styles.header}><Pressable onPress={onMenu} hitSlop={12} accessibilityLabel="Open menu"><Text style={styles.headerIcon}>☰</Text></Pressable><View><Text style={styles.headerBrand}>Thinkers</Text><Text style={[styles.headerRole, {color: colors.roles[role]}]}>{role}</Text></View><View style={styles.headerActions}><Pressable onPress={onSearch} hitSlop={12} accessibilityLabel="Search"><Text style={styles.headerIcon}>⌕</Text></Pressable><Pressable onPress={onNotifications} hitSlop={12} accessibilityLabel="Notifications"><Text style={styles.headerIcon}>♧</Text></Pressable></View></View>;
}

function MainScreen({screen, role, username, session, profileUserId, profilePostsUserId, profileCollection, onNavigate, onOpenProfile, onOpenProfilePosts, onOpenProfileCollection}: {screen: Screen; role: Role; username: string; session: Session; profileUserId?: string; profilePostsUserId?: string; profileCollection?: string; onNavigate: (screen: Screen) => void; onOpenProfile: (id: string) => void; onOpenProfilePosts: (id: string) => void; onOpenProfileCollection: (id: string, section: string) => void}) {
  switch (screen) {
    case 'search': return <SearchScreen role={role} token={session.token} onOpenProfile={onOpenProfile} />;
    case 'create': return <CreateScreen token={session.token} userId={session.userId} />;
    case 'messages': return <LiveMessagesScreen key={session.userId} token={session.token} userId={session.userId} />;
    case 'notifications': return <LiveNotificationsScreen token={session.token} userId={session.userId} onEmergency={() => onNavigate('emergency')} />;
    case 'profile': return <LiveProfileScreen role={role} username={username} token={session.token} userId={profileUserId || session.userId} ownUserId={session.userId} onNavigate={onNavigate} onOpenProfilePosts={onOpenProfilePosts} onOpenProfileCollection={onOpenProfileCollection} />;
    case 'profilePosts': return <ProfilePostsScreen token={session.token} viewerId={session.userId} profileUserId={profilePostsUserId || session.userId} onOpenProfile={onOpenProfile} />;
    case 'profileCollection': return <ProfileCollectionScreen token={session.token} viewerId={session.userId} profileUserId={profilePostsUserId || session.userId} section={profileCollection || 'Posts'} />;
    case 'profileEdit': return <EditRoleProfileScreen key={session.userId} token={session.token} userId={session.userId} role={session.role} onDone={() => onNavigate('profile')} />;
    case 'video': return <LiveVideoScreen token={session.token} userId={session.userId} />;
    case 'media': return <LiveMediaScreen token={session.token} userId={session.userId} />;
    case 'blog': return <LiveBlogScreen token={session.token} userId={session.userId} />;
    case 'settings': return <LiveSettingsScreen token={session.token} userId={session.userId} />;
    case 'help': return <SimpleScreen title="Help" text="Find answers, report an issue, or contact Thinkers support." />;
    case 'emergency': return <EmergencyScreen />;
    default: return <HomeScreen role={role} token={session.token} userId={session.userId} profilePicture={session.profilePicture} onCreate={() => onNavigate('create')} onOpenProfile={onOpenProfile} />;
  }
}

function HomeScreen({role, token, userId, profilePicture, onCreate, onOpenProfile}: {role: Role; token: string; userId: string; profilePicture?: string | null; onCreate: () => void; onOpenProfile: (id: string) => void}) {
  const [tab, setTab] = useState<FeedTab>('Global');
  const [posts, setPosts] = useState<CardPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);

  const loadPage = useCallback(async (requestedPage: number, append: boolean) => {
    if (append) setLoadingMore(true); else setLoading(true);
    setError('');
    try {
      const response = tab === 'Global'
        ? await getFeed(token, userId, requestedPage)
        : await getRelationIds(token, userId, tab.toLowerCase() as 'friends' | 'following' | 'followers').then(async ids => {
          if (!ids.length) return {posts: [], pagination: {hasNextPage: false}};
          const feed = await getFeed(token, userId, requestedPage);
          return {...feed, posts: (feed.posts || []).filter(post => ids.includes(postOwnerId(post)))};
        });
      const cards = await Promise.all((response.posts || []).map(async post => {
        const card = toPostCard(post);
        if (card.originalOwnerId && !card.originalProfilePicture) {
          try {
            const detail = await getUserDetail(token, card.originalOwnerId, userId);
            card.originalName = detail.user?.fullName || detail.user?.username || card.originalName;
            card.originalProfilePicture = detail.user?.profilePicture;
            card.originalRole = (detail.user?.user_role || detail.user?.role || card.originalRole) as Role;
            card.name = card.originalName || card.name;
            card.role = card.originalRole || card.role;
            card.profilePicture = card.originalProfilePicture || card.profilePicture;
          } catch { /* retain API-provided details */ }
        }
        return card;
      }));
      setPosts(current => append ? [...current, ...cards] : cards);
      setPage(requestedPage);
      setHasMore(Boolean(response.pagination?.hasNextPage ?? (response.posts || []).length === 10));
    } catch (errorResponse) {
      if (!append) setPosts([]);
      setError(errorResponse instanceof Error ? errorResponse.message : 'Unable to load the live feed.');
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, [tab, token, userId]);

  useEffect(() => { setPage(1); setHasMore(false); loadPage(1, false); }, [loadPage]);

  return <ScrollView contentContainerStyle={styles.screenPad} showsVerticalScrollIndicator={false}>
    <View style={styles.greetingRow}><View><Text style={styles.eyebrow}>GOOD MORNING</Text><Text style={styles.screenHeading}>Your Thinkers feed</Text></View><View style={[styles.roleBadge, {backgroundColor: `${colors.roles[role]}22`}]}><Text style={[styles.roleBadgeText, {color: colors.roles[role]}]}>{role}</Text></View></View>
    <Pressable style={styles.createPrompt} onPress={onCreate}><Avatar name="You" role={role} profilePicture={profilePicture} /><Text style={styles.promptText}>Spread an idea, update, or discovery...</Text><Text style={styles.addText}>＋</Text></Pressable>
    <View style={styles.tabRow}>{(['Global', 'Friends', 'Following', 'Followers'] as FeedTab[]).map(item => <Pressable key={item} onPress={() => setTab(item)} style={[styles.feedTab, tab === item && styles.feedTabActive]}><Text style={[styles.feedTabText, tab === item && styles.feedTabTextActive]}>{item}</Text></Pressable>)}</View>
    <Text style={styles.sectionHint}>{loading ? 'Loading your live Thinkers feed…' : error || (tab === 'Global' ? 'Curated community content, including posts you have spread.' : `${tab} posts from your live connections`)}</Text>
    {!loading && !error && posts.length === 0 ? <View style={styles.emptyState}><Text style={styles.emptyTitle}>No {tab === 'Global' ? 'live' : tab.toLowerCase()} posts</Text><Text style={styles.mutedText}>{tab === 'Global' ? 'Posts from the Thinkers API will appear here.' : `No posts were found from your ${tab.toLowerCase()}.`}</Text></View> : null}
    {posts.map((post, index) => <PostCard key={`${post.postId || post.name}-${index}`} post={post} token={token} userId={userId} onOpenProfile={onOpenProfile} onChanged={() => loadPage(1, false)} />)}
    {!loading && !error && hasMore ? <Pressable style={styles.loadMoreButton} onPress={() => loadPage(page + 1, true)} disabled={loadingMore}><Text style={styles.loadMoreText}>{loadingMore ? 'Loading…' : 'Load more'}</Text></Pressable> : null}
  </ScrollView>;
}

function postOwnerId(post: RemotePost): string {
  const owner = (post as any).user_id || post.user?._id || '';
  return String(typeof owner === 'object' ? owner._id || owner.id || '' : owner);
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
  return date.toLocaleDateString('en-IN', {day: '2-digit', month: 'short', year: 'numeric'});
}

function LinkedPostText({text}: {text: string}) {
  const [expanded, setExpanded] = useState(false);
  const isLong = text.length > 280;
  const visibleText = isLong && !expanded ? `${text.slice(0, 280).trimEnd()}…` : text;
  return <View><Text style={styles.postText}>{visibleText.split(/((?:https?:\/\/|www\.)[^\s]+)/gi).map((part, index) => /^https?:\/\//i.test(part) || /^www\./i.test(part) ? <Text key={`${part}-${index}`} style={styles.postLink} onPress={() => openExternalLink(part)}>{part}</Text> : part)}</Text>{isLong ? <Pressable onPress={() => setExpanded(value => !value)} accessibilityRole="button"><Text style={styles.readMore}>{expanded ? 'Read Less' : 'Read More'}</Text></Pressable> : null}</View>;
}

function openExternalLink(value: string) { const href = /^https?:\/\//i.test(value) ? value : `https://${value}`; Linking.openURL(href).catch(() => undefined); }
function isUsernameField(path: string): boolean { const key = path.split('.').pop()?.replace(/\[\d+\]/g, '').toLowerCase() || ''; return key === 'username' || key === 'user_name'; }
function isImageReference(label: string, value: string): boolean { return /(image|photo|picture|avatar|logo|thumbnail|media)/i.test(label) || /\.(?:png|jpe?g|gif|webp|svg)(?:[?#].*)?$/i.test(value) || /\/uploads\//i.test(value); }
function ProfileValue({label, value}: {label: string; value: string}) { if (isImageReference(label, value)) return <Image source={{uri: mediaUrl(value)}} style={styles.profileFieldImage} resizeMode="contain" accessibilityLabel={label} />; if (/^(?:https?:\/\/|www\.)/i.test(value)) return <Pressable onPress={() => openExternalLink(value)}><Text style={[styles.profileDataValueWide, styles.postLink]}>{value}</Text></Pressable>; return <Text style={styles.profileDataValueWide}>{value}</Text>; }

function toPostCard(post: RemotePost): CardPost {
  const role = (post.role || post.user_role || post.user?.role || 'Socializer') as Role;
  return {
    postId: post._id || post.post_id,
    ownerId: postOwnerId(post),
    displayOwnerId: post.original_user?.original_user?.user_id || postOwnerId(post),
    name: post.original_user?.original_user?.fullName || post.original_user?.original_user?.username || post.fullName || post.username || post.user?.fullName || 'Thinkers member',
    role: roles.includes((post.original_user?.original_user?.user_role || role) as Role) ? (post.original_user?.original_user?.user_role || role) as Role : 'Socializer' as Role,
    time: formatPostDate(post.createdAt || post.CreatedTimeStamp || post.created_at || post.updated_at),
    text: post.content || post.text || post.title || 'Shared an update with the Thinkers community.',
    type: post.type === 'Video' ? 'Video' : post.type === 'Blog' ? 'Blog' : 'Text',
    postLabel: postTypeLabel(post),
    contentType: post.contentType,
    mediaFilename: post.metadata?.media?.filename,
    profilePicture: post.profilePicture || post.user?.profilePicture,
    visibility: (post as any).visibility,
    originalOwnerId: post.original_user?.original_user?.user_id,
    originalName: post.original_user?.original_user?.fullName || post.original_user?.original_user?.username,
    originalRole: (post.original_user?.original_user?.user_role || 'Socializer') as Role,
    salutes: post.numSalute || 0,
    hates: (post as any).numHate || 0,
    compliments: post.numCompliments || 0,
    spreads: post.numSpread || 0,
    saves: post.numSaved || 0,
    tags: (post as any).numTags || 0,
    saluted: Boolean(post.isSaluted),
    hated: Boolean((post as any).isHated),
    spread: Boolean((post as any).isSpread),
    saved: Boolean(post.isSaved),
  };
}

function PostCard({post, token, userId, onOpenProfile, onChanged}: {post: CardPost; token: string; userId: string; onOpenProfile?: (id: string) => void; onChanged?: () => void}) {
  const [state, setState] = useState(post);
  const [imageOpen, setImageOpen] = useState(false);
  const [actionUsersOpen, setActionUsersOpen] = useState(false);
  useEffect(() => { if (post.originalOwnerId && !post.originalProfilePicture) getUserDetail(token, post.originalOwnerId, userId).then(detail => setState(current => ({...current, name: detail.user?.fullName || detail.user?.username || current.name, profilePicture: detail.user?.profilePicture || current.profilePicture, role: (detail.user?.user_role || detail.user?.role || current.role) as Role, originalName: detail.user?.fullName || detail.user?.username || current.originalName, originalProfilePicture: detail.user?.profilePicture, originalRole: (detail.user?.user_role || detail.user?.role || current.originalRole) as Role}))).catch(() => undefined); }, [post.originalOwnerId, post.originalProfilePicture, token, userId]);
  const [menuOpen, setMenuOpen] = useState(false);
  const [tagTarget, setTagTarget] = useState('');
  const [commentOpen, setCommentOpen] = useState(false);
  const [commentText, setCommentText] = useState('');
  const [comments, setComments] = useState<Array<{_id?: string; reply?: string; user?: {fullName?: string; username?: string}}>>([]);
  const act = async (kind: 'salute' | 'hate' | 'save' | 'spread') => {
    if (!state.postId) { Alert.alert('Unavailable', 'This post cannot be actioned right now.'); return; }
    try {
      if (kind === 'salute') await toggleSalute(token, userId, state.postId, 'salute');
      if (kind === 'hate') await toggleSalute(token, userId, state.postId, 'hate');
      if (kind === 'save') await toggleSave(token, userId, state.postId);
      const spreadResult = kind === 'spread' ? await toggleSpread(token, state.postId) : undefined;
      setState(current => kind === 'salute' ? {...current, saluted: !current.saluted, salutes: Math.max(0, current.salutes + (current.saluted ? -1 : 1))} : kind === 'hate' ? {...current, hated: !current.hated, hates: Math.max(0, current.hates + (current.hated ? -1 : 1))} : kind === 'save' ? {...current, saved: !current.saved, saves: Math.max(0, current.saves + (current.saved ? -1 : 1))} : {...current, spread: spreadResult?.spread ?? !current.spread, spreads: spreadResult?.numSpread ?? Math.max(0, current.spreads + (spreadResult?.spread ? 1 : -1))});
      if (kind === 'spread') onChanged?.();
    } catch (error) { Alert.alert('Action failed', error instanceof Error ? error.message : 'Please try again.'); }
  };
  const toggleComments = async () => { if (!state.postId) return; const next = !commentOpen; setCommentOpen(next); if (next) getPostComments(token, state.postId).then(response => setComments(response.compliments || [])).catch(() => setComments([])); };
  const submitComment = async () => { if (!state.postId || !commentText.trim()) return; try { await addPostComment(token, userId, state.postId, commentText.trim()); setCommentText(''); const response = await getPostComments(token, state.postId); setComments(response.compliments || []); setState(current => ({...current, salutes: current.salutes})); } catch (error) { Alert.alert('Comment failed', error instanceof Error ? error.message : 'Please try again.'); } };
  const owner = state.ownerId === userId;
  const report = async () => { if (!state.postId) return; try { await reportPost(token, state.postId, 'Other'); setMenuOpen(false); Alert.alert('Reported', 'Thank you. The post has been reported.'); } catch (error) { Alert.alert('Report failed', error instanceof Error ? error.message : 'Please try again.'); } };
  const remove = async () => { if (!state.postId) return; try { await deletePost(token, state.postId); setMenuOpen(false); Alert.alert('Deleted', 'Your post was deleted.'); } catch (error) { Alert.alert('Delete failed', error instanceof Error ? error.message : 'Please try again.'); } };
  const visibility = async () => { if (!state.postId) return; const next = state.visibility === 'Public' ? 'Friends/Followers' : state.visibility === 'Friends/Followers' ? 'Lock' : 'Public'; try { await updatePostVisibility(token, state.postId, next); setState(current => ({...current, visibility: next})); setMenuOpen(false); } catch (error) { Alert.alert('Visibility update failed', error instanceof Error ? error.message : 'Please try again.'); } };
  const tag = async () => { if (!state.postId || !tagTarget.trim()) return; try { await tagPost(token, state.postId, tagTarget.trim(), userId); setTagTarget(''); Alert.alert('Tagged', 'The user was tagged on this post.'); } catch (error) { Alert.alert('Tag failed', error instanceof Error ? error.message : 'Please try again.'); } };
  return <><View style={styles.card}><View style={styles.postHeaderRow}><Pressable style={[styles.postHeader, styles.postHeaderAuthor]} onPress={() => state.ownerId && onOpenProfile?.(state.ownerId)}><Avatar name={state.name} role={state.role} profilePicture={state.profilePicture} /><View style={styles.flex}><Text style={styles.postName}>{state.name}</Text><Text style={[styles.postMeta, {color: colors.roles[state.role]}]}>Posted {state.time} · {roleInitial(state.role)} {state.role}</Text><Text style={styles.postTypeLabel}>{state.postLabel}</Text></View></Pressable><Pressable style={styles.moreButton} onPress={() => setMenuOpen(value => !value)}><Text style={styles.more}>•••</Text></Pressable></View>{menuOpen ? <View style={styles.actionMenu}>{owner ? <><Pressable onPress={visibility}><Text style={styles.menuAction}>Edit Visibility ({state.visibility || 'Public'})</Text></Pressable><Pressable onPress={remove}><Text style={styles.menuAction}>Delete</Text></Pressable></> : <Pressable onPress={report}><Text style={styles.menuAction}>Report</Text></Pressable>}<TextInput style={styles.tagInput} placeholder="User ID to tag" value={tagTarget} onChangeText={setTagTarget} placeholderTextColor="#98A2B3" /><Pressable onPress={tag}><Text style={styles.menuAction}>Tag</Text></Pressable></View> : null}<LinkedPostText text={state.text} />{state.mediaFilename && state.contentType === 'picture' ? <Pressable onPress={() => setImageOpen(true)} accessibilityRole="button" accessibilityLabel="Open shared Thinkers photo"><Image source={{uri: mediaUrl(state.mediaFilename)}} style={styles.remoteImage} resizeMode="cover" accessibilityLabel="Shared Thinkers photo" /></Pressable> : null}{state.mediaFilename && state.contentType === 'video' ? <Video source={{uri: mediaUrl(state.mediaFilename)}} style={styles.remoteVideo} controls resizeMode="contain" /> : null}{state.mediaFilename && state.contentType === 'audio' ? <Video source={{uri: mediaUrl(state.mediaFilename)}} style={styles.audioPlayer} controls /> : null}{state.type === 'Blog' && !state.mediaFilename && <View style={styles.blogPreview}><Text style={styles.blogTitle}>Blog article</Text><Text style={styles.blogText}>Read the full article in Thinkers.</Text></View>}<View style={styles.actionRow}><Pressable onPress={() => act('salute')}><Text style={[styles.action, state.saluted && {color: colors.action}]}>♡ Salute {state.salutes || 0}</Text></Pressable><Pressable onPress={() => act('hate')}><Text style={[styles.action, state.hated && {color: colors.danger}]}>☹ Hate {state.hates || 0}</Text></Pressable><Pressable onPress={toggleComments}><Text style={styles.action}>◌ Compliment {comments.length || state.compliments || 0}</Text></Pressable><View style={[styles.spreadAction]}><Pressable onPress={() => act('spread')}><Text style={[styles.action, state.spread && {color: colors.primary}]}>↗ Spread</Text></Pressable><Pressable onPress={() => setActionUsersOpen(true)}><Text style={styles.actionCount}>{state.spreads || 0}</Text></Pressable></View><Pressable onPress={() => act('save')}><Text style={[styles.action, state.saved && {color: colors.primary}]}>▱ Save {state.saves || 0}</Text></Pressable></View>{commentOpen ? <View style={styles.commentBox}><TextInput style={styles.commentInput} placeholder="Write a compliment..." value={commentText} onChangeText={setCommentText} placeholderTextColor="#98A2B3" /><Pressable style={styles.commentButton} onPress={submitComment}><Text style={styles.commentButtonText}>Post</Text></Pressable>{comments.slice(0, 3).map((comment, commentIndex) => <Text key={comment._id || commentIndex} style={styles.commentText}><Text style={styles.commentAuthor}>{comment.user?.fullName || comment.user?.username || 'Thinkers member'}: </Text>{comment.reply}</Text>)}</View> : null}</View><ActionUsersModal visible={actionUsersOpen} postId={state.postId} token={token} action="spread" onClose={() => setActionUsersOpen(false)} onOpenProfile={onOpenProfile} /><MediaViewer visible={imageOpen} uri={state.mediaFilename ? mediaUrl(state.mediaFilename) : ''} onClose={() => setImageOpen(false)} /></>;
}

// Legacy visual reference retained while the live search implementation is exercised.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function SearchScreenLegacy({role}: {role: Role}) { const [query, setQuery] = useState(''); return <ScrollView contentContainerStyle={styles.screenPad}><Text style={styles.screenHeading}>Search</Text><Text style={styles.screenSubheading}>Find people, ideas, and media across Thinkers.</Text><TextInput style={styles.searchInput} placeholder="Search..." value={query} onChangeText={setQuery} /><Text style={styles.fieldLabel}>Role</Text><View style={styles.chipRow}>{['All', ...roles].map(item => <Text key={item} style={[styles.chip, item === role && {backgroundColor: `${colors.roles[role]}22`, color: colors.roles[role]}]}>{item}</Text>)}</View><Text style={styles.fieldLabel}>Content type</Text><View style={styles.chipRow}>{['People', 'Blog', 'Article', 'Video', 'Photo', 'Audio'].map(item => <Text key={item} style={styles.chip}>{item}</Text>)}</View><Text style={styles.fieldLabel}>Area of interest</Text><View style={styles.filterCard}><Text style={styles.filterText}>Technology</Text><Text style={styles.filterText}>Health & Medicine</Text><Text style={styles.filterText}>Education</Text><Text style={styles.filterText}>Finance & Economics</Text><Text style={styles.filterText}>Environment & Sustainability</Text></View><Text style={styles.sectionTitle}>Recent results</Text><View style={styles.card}><Text style={styles.postName}>{query ? `Results for “${query}”` : 'Start searching'}</Text><Text style={styles.mutedText}>People, projects, blogs, videos, photos, and audio will appear here.</Text></View></ScrollView>; }

function SearchScreen({role, token, onOpenProfile}: {role: Role; token: string; onOpenProfile: (id: string) => void}) {
  const [query, setQuery] = useState('');
  const [selectedRole, setSelectedRole] = useState('all');
  const [results, setResults] = useState<Array<{user_id: string; username: string; fullName: string; user_role: string; profilePicture?: string | null}>>([]);
  useEffect(() => {
    const timer = setTimeout(() => {
      searchUsers(token, query, selectedRole).then(async response => { const users = (response.users || []) as Array<{user_id: string; username: string; fullName: string; user_role: string; profilePicture?: string | null}>; const enriched = await Promise.all(users.map(async user => { if (user.profilePicture) return user; try { const detail = await getUserDetail(token, user.user_id); return {...user, profilePicture: detail.user?.profilePicture}; } catch { return user; } })); setResults(enriched); }).catch(() => setResults([]));
    }, 300);
    return () => clearTimeout(timer);
  }, [query, token, selectedRole]);
  return <ScrollView contentContainerStyle={styles.screenPad}><Text style={styles.screenHeading}>Search</Text><Text style={styles.screenSubheading}>Find people, ideas, and media across Thinkers.</Text><TextInput style={styles.searchInput} placeholder="Search people..." value={query} onChangeText={setQuery} /><Text style={styles.fieldLabel}>Role</Text><View style={styles.chipRow}>{['All', ...roles].map(item => <Pressable key={item} onPress={() => setSelectedRole(item === 'All' ? 'all' : item)}><Text style={[styles.chip, (item === 'All' ? selectedRole === 'all' : selectedRole === item) && {backgroundColor: `${colors.roles[role]}22`, color: colors.roles[role]}]}>{item}</Text></Pressable>)}</View><Text style={styles.sectionTitle}>People</Text>{results.length ? results.map(item => <Pressable key={item.user_id} style={styles.card} onPress={() => onOpenProfile(item.user_id)}><Avatar name={item.fullName || 'Thinkers member'} role={roles.includes(item.user_role as Role) ? item.user_role as Role : 'Socializer'} profilePicture={item.profilePicture} /><View style={styles.searchResultText}><Text style={styles.postName}>{item.fullName || 'Thinkers member'}</Text><Text style={styles.mutedText}>{roleInitial(item.user_role as Role)} {item.user_role}</Text></View></Pressable>) : <View style={styles.card}><Text style={styles.postName}>{query ? 'No people found' : 'Start searching'}</Text><Text style={styles.mutedText}>Search results are loaded from the Thinkers API.</Text></View>}</ScrollView>;
}

function roleInitial(role?: Role | string) { return String(role || 'Socializer').toLowerCase().startsWith('research') ? 'R' : String(role || '').toLowerCase().startsWith('invest') ? 'I' : 'S'; }
function Avatar({name, role, profilePicture, small = false}: {name: string; role: Role; profilePicture?: string | null; small?: boolean}) {
  const color = colors.roles[role] || colors.roles.Socializer;
  return <View style={[small ? styles.profileAvatarSmall : styles.avatar, {backgroundColor: `${color}22`, borderColor: color}, profilePicture ? styles.avatarRing : styles.avatarNoRing]}>{profilePicture ? <Image accessibilityLabel={name} source={{uri: mediaUrl(profilePicture)}} style={small ? styles.avatarImageSmall : styles.avatarImage} /> : <Text style={[styles.avatarText, {color}]}>{roleInitial(role)}</Text>}</View>;
}

function CreateScreen({token, userId}: {token: string; userId: string}) { const [type, setType] = useState('Text'); const [title, setTitle] = useState(''); const [content, setContent] = useState(''); const [drafts, setDrafts] = useState<Array<{title: string; content: string; type: string}>>([]); const [busy, setBusy] = useState(false); useEffect(() => { AsyncStorage.getItem('@thinkersocial/drafts').then(value => { if (value) setDrafts(JSON.parse(value)); }).catch(() => undefined); }, []); const saveDraft = async () => { const next = [...drafts, {title, content, type}]; setDrafts(next); await AsyncStorage.setItem('@thinkersocial/drafts', JSON.stringify(next)); Alert.alert('Draft saved', 'Your draft is available in Drafts.'); }; const publish = async () => { if (!content.trim()) { Alert.alert('Missing content', 'Add content before publishing.'); return; } setBusy(true); try { await createPost(token, userId, content.trim(), title.trim()); Alert.alert('Published', 'Your post was published to ThinkerSocial.'); setTitle(''); setContent(''); } catch (error) { Alert.alert('Publish failed', error instanceof Error ? error.message : 'Please try again.'); } finally { setBusy(false); } }; return <ScrollView contentContainerStyle={styles.screenPad}><View style={styles.greetingRow}><Text style={styles.screenHeading}>Create</Text><Pressable onPress={() => Alert.alert('Drafts', drafts.length ? `${drafts.length} saved draft(s) available on this device.` : 'No saved drafts yet.')}><Text style={styles.linkText}>Drafts ({drafts.length})</Text></Pressable></View><View style={styles.chipRow}>{['Text', 'Image', 'Audio', 'Video', 'Blog'].map(item => <Pressable key={item} onPress={() => setType(item)} style={[styles.contentType, type === item && styles.contentTypeActive]}><Text style={type === item ? styles.contentTypeTextActive : styles.contentTypeText}>{item}</Text></Pressable>)}</View><Text style={styles.fieldLabel}>Title</Text><TextInput style={styles.input} placeholder="Give your content a clear title" value={title} onChangeText={setTitle} /><Text style={styles.fieldLabel}>Content</Text><TextInput style={[styles.input, styles.multiline]} placeholder="Spread your ideas with the Thinkers community" value={content} onChangeText={setContent} multiline textAlignVertical="top" />{type === 'Video' && <View style={styles.infoBox}><Text style={styles.infoText}>Video upload can be added from the media picker.</Text></View>}<View style={styles.buttonRow}><Pressable style={styles.secondaryButton} onPress={saveDraft}><Text style={styles.secondaryButtonText}>Save draft</Text></Pressable><Pressable style={[styles.primaryButtonSmall, busy && styles.buttonDisabled]} onPress={publish} disabled={busy}><Text style={styles.primaryButtonText}>{busy ? 'Publishing…' : 'Publish'}</Text></Pressable></View></ScrollView>; }

function LiveMessagesScreen({
  token,
  userId,
}: {
  token: string;
  userId: string;
}) {
  const { contacts, current, thread, canSend, select, edit, send, reload } =
    useMessageThreads(token, userId);
  const recipient = current?.fullName || current?.username;
  return (
    <View style={styles.flex}>
      <ScrollView
        contentContainerStyle={styles.screenPad}
        keyboardShouldPersistTaps="handled"
      >
        <Text style={styles.screenHeading}>Messages</Text>
        <Text style={styles.screenSubheading}>
          Conversations and online presence from Thinkers.
        </Text>
        {contacts.length ? (
          contacts.map(contact => {
            const selected = current?.id === contact.id;
            return (
              <Pressable
                key={contact.id}
                accessibilityRole="button"
                accessibilityState={{ selected }}
                accessibilityLabel={
                  'Chat with ' + (contact.fullName || contact.username)
                }
                style={[styles.messageRow, selected && styles.selectedContact]}
                onPress={() => select(contact.id)}
              >
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {(contact.fullName || contact.username || '?')[0]}
                  </Text>
                  {contact.isOnline && <View style={styles.onlineDot} />}
                </View>
                <View style={styles.flex}>
                  <Text style={styles.postName}>
                    {contact.fullName || contact.username}
                  </Text>
                  <Text style={styles.mutedText}>
                    @{contact.username}{' '}
                    {contact.unreadCount
                      ? '· ' + contact.unreadCount + ' unread'
                      : ''}
                  </Text>
                </View>
              </Pressable>
            );
          })
        ) : (
          <View style={styles.emptyState}>
            <Text style={styles.emptyTitle}>No conversations yet</Text>
            <Text style={styles.mutedText}>
              Follow or message a Thinkers member to start a conversation.
            </Text>
          </View>
        )}
        {current && (
          <View key={current.id}>
            {thread.loading && (
              <ActivityIndicator
                color={colors.primary}
                accessibilityLabel="Loading conversation"
              />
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
      </ScrollView>
      {current && (
        <View key={current.id} style={styles.messageFooter}>
          <Text style={styles.postName} numberOfLines={1}>
            To {recipient}
            {current.fullName && current.username
              ? ' · @' + current.username
              : ''}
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

function LiveNotificationsScreen({token, userId, onEmergency}: {token: string; userId: string; onEmergency: () => void}) { const [items, setItems] = useState<Array<{_id?: string; title?: string; message?: string; actorDetail?: {fullName?: string}}>>([]); useEffect(() => { getNotifications(token, userId).then(response => setItems(response.data || [])).catch(() => setItems([])); }, [token, userId]); return <ScrollView contentContainerStyle={styles.screenPad}><Text style={styles.screenHeading}>Notifications</Text><Text style={styles.screenSubheading}>Live activity from your Thinkers account.</Text>{items.length ? items.map((item, index) => <View key={item._id || `${item.title}-${index}`} style={styles.notificationRow}><Text style={styles.notificationIcon}>◌</Text><View style={styles.flex}><Text style={styles.postName}>{item.title || item.message || 'New Thinkers activity'}</Text><Text style={styles.mutedText}>{item.actorDetail?.fullName || 'Thinkers'} sent an update</Text></View><View style={styles.unreadDot} /></View>) : <View style={styles.emptyState}><Text style={styles.emptyTitle}>You’re all caught up</Text><Text style={styles.mutedText}>New activity will appear here.</Text></View>}<Pressable style={styles.emergencyButton} onPress={onEmergency}><Text style={styles.emergencyText}>⚠  Emergency services</Text></Pressable></ScrollView>; }

function LiveProfileScreen({role, username, token, userId, ownUserId, onNavigate, onOpenProfilePosts, onOpenProfileCollection}: {role: Role; username: string; token: string; userId: string; ownUserId: string; onNavigate: (screen: Screen) => void; onOpenProfilePosts: (id: string) => void; onOpenProfileCollection: (id: string, section: string) => void}) {
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [profileData, setProfileData] = useState<Record<string, unknown>>({});
  const [person, setPerson] = useState<{name: string; role: Role; picture?: string | null}>({name: username, role});
  const [following, setFollowing] = useState(false);
  const own = userId === ownUserId;
  useEffect(() => { setProfileData({}); Promise.all([getStats(token, userId), getUserDetail(token, userId, ownUserId), getProfile(token, userId)]).then(([stats, detail, profile]) => { setCounts(stats.counts || {}); setProfileData(profile.data || profile.profile || {}); const u = detail.user; if (u) setPerson({name: u.fullName || u.username || username, role: roles.includes((u.user_role || u.role) as Role) ? (u.user_role || u.role) as Role : role, picture: u.profilePicture}); }).catch(() => undefined); if (!own) getFollowStatus(token, ownUserId, userId).then(result => setFollowing(Boolean(result.isFollowing))).catch(() => undefined); }, [token, userId, ownUserId, own, role, username]);
  useEffect(() => {
    setPerson({name: own ? username : 'Loading profile…', role: own ? role : 'Socializer'});
    getStats(token, userId).then(stats => setCounts(stats.counts || (stats as any).data?.counts || {})).catch(() => setCounts({}));
    getProfile(token, userId).then(profile => setProfileData(profile.data || profile.profile || {})).catch(() => setProfileData({}));
    getUserDetail(token, userId, ownUserId).then(detail => {
      const u = detail.user;
      if (u) setPerson({name: u.fullName || (own ? u.username : 'Thinkers member') || (own ? username : 'Thinkers member'), role: roles.includes((u.user_role || u.role) as Role) ? (u.user_role || u.role) as Role : (own ? role : 'Socializer'), picture: u.profilePicture});
    }).catch(() => undefined);
  }, [token, userId, ownUserId, own, username, role]);
  const openSection = (label: string) => { if (label === 'Posts') onOpenProfilePosts(userId); else onOpenProfileCollection(userId, label); };
  const follow = async () => { try { const result = await toggleFollow(token, ownUserId, userId); setFollowing(Boolean(result.isFollowing ?? !following)); } catch (error) { Alert.alert('Follow failed', error instanceof Error ? error.message : 'Please try again.'); } };
  const visibleProfileFields = Object.entries(profileData).filter(([label, value]) => !isHiddenProfileField(String(label)) && (own || !isUsernameField(String(label))) && (typeof value === 'string' || typeof value === 'number')).slice(0, 8);
  return <ScrollView contentContainerStyle={styles.screenPad}><View style={styles.profileHero}><View style={[styles.profileAvatar, {borderColor: colors.roles[person.role]}]}>{person.picture ? <Image source={{uri: mediaUrl(person.picture)}} style={styles.profileAvatarImage} /> : <Text style={styles.profileAvatarText}>{roleInitial(person.role)}</Text>}</View><Text style={styles.screenHeading}>{person.name}</Text><Text style={[styles.roleBadgeText, {color: colors.roles[person.role]}]}>{roleInitial(person.role)} · {person.role}</Text><Text style={styles.mutedText}>{roleCopy[person.role].tagline}</Text>{own ? <Pressable style={styles.secondaryButton} onPress={() => onNavigate('profileEdit')}><Text style={styles.secondaryButtonText}>Edit profile</Text></Pressable> : <Pressable style={styles.primaryButton} onPress={follow}><Text style={styles.primaryButtonText}>{following ? 'Following' : 'Follow'}</Text></Pressable>}</View><RoleProfileTabs token={token} userId={userId} role={person.role} hideUsername={!own} />{visibleProfileFields.length ? <View style={styles.profileDataCard}><Text style={styles.sectionTitle}>Profile data</Text>{visibleProfileFields.map(([label, value]) => <View key={label} style={styles.profileDataRow}><Text style={styles.profileDataLabel}>{label}</Text><ProfileValue label={String(label)} value={String(value)} /></View>)}</View> : null}<Text style={styles.sectionTitle}>{own ? 'Your profile' : `${person.name}'s profile`}</Text><View style={styles.profileGrid}>{[['Posts', 'posts'], ['Followings', 'followings'], ['Followers', 'followers'], ['Friends', 'friends'], ['Blogs', 'blogs'], ['Photos', 'photos'], ['Audio', 'audios'], ['Videos', 'videos'], ['Tags', 'tags'], ['Saved', 'saved']].map(([label, key]) => <Pressable key={label} style={styles.profileItem} onPress={() => openSection(label)}><Text style={styles.profileItemIcon}>◌</Text><Text style={styles.profileItemText}>{label}</Text><Text style={styles.mutedText}>{counts[key] || 0}</Text></Pressable>)}</View>{own ? <Pressable style={styles.secondaryButton} onPress={() => onNavigate('settings')}><Text style={styles.secondaryButtonText}>Settings and privacy</Text></Pressable> : null}</ScrollView>;
}

const profileTabsForRole = (role: Role): Array<{key: string; label: string}> => [{key: 'overview', label: 'Overview'}, {key: 'personalInfo', label: 'Personal Information'}, {key: 'professionalInfo', label: 'Professional Information'}, ...(role === 'Researcher' ? [{key: 'entrepreneurStartup', label: 'Entrepreneur / Startup'}, {key: 'productProcessInfo', label: 'Product / Process'}, {key: 'capitalRaiseOverview', label: 'Capital Raise Overview'}, {key: 'researcherInfo', label: 'Researcher Information'}] : role === 'Investor' ? [{key: 'investorInfo', label: 'Investor Information'}, {key: 'investmentOverview', label: 'Investment Overview'}, {key: 'researcherInfo', label: 'Researcher Information'}] : [])];

function isHiddenProfileField(path: string): boolean { const key = path.split('.').pop()?.replace(/\[\d+\]/g, '').toLowerCase() || ''; return key === 'id' || key === '_id' || key === 'userid' || key === 'user_id' || key === 'profileid' || key === 'profile_id'; }
function profileFieldLabel(path: string): string { return path.split('.').pop()?.replace(/\[(\d+)\]/g, ' $1').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, value => value.toUpperCase()) || path; }
function profileLeaves(value: unknown, path = '', hideUsername = false): Array<{path: string; label: string; value: string}> { if (value === null || value === undefined) return []; if (Array.isArray(value)) return value.flatMap((item, index) => profileLeaves(item, `${path}[${index}]`, hideUsername)); if (typeof value === 'object') return Object.entries(value as Record<string, unknown>).flatMap(([key, item]) => profileLeaves(item, path ? `${path}.${key}` : key, hideUsername)); return isHiddenProfileField(path) || (hideUsername && isUsernameField(path)) ? [] : [{path, label: profileFieldLabel(path), value: String(value)}]; }
function updateProfilePath(source: Record<string, unknown>, path: string, value: string): Record<string, unknown> { const next = JSON.parse(JSON.stringify(source)); const parts = path.replace(/\[(\d+)\]/g, '.$1').split('.').filter(Boolean); let cursor: any = next; parts.forEach((part, index) => { if (index === parts.length - 1) cursor[part] = value; else cursor = cursor[part]; }); return next; }

function ProfileTabData({data, editable, hideUsername = false, onChange}: {data: Record<string, unknown>; editable: boolean; hideUsername?: boolean; onChange?: (data: Record<string, unknown>) => void}) { const leaves = profileLeaves(data, '', hideUsername); return <View style={styles.profileTabData}>{leaves.length ? leaves.map(field => <View key={field.path} style={styles.profileFieldBlock}><Text style={styles.profileDataLabel}>{field.label}</Text>{editable && !isUsernameField(field.path) && !['role','fullName'].includes(field.path) ? <><ProfileValue label={field.label} value={field.value} /><TextInput style={styles.profileFieldInput} value={field.value} onChangeText={value => onChange?.(updateProfilePath(data, field.path, value))} multiline /></> : <ProfileValue label={field.label} value={field.value} />}</View>) : <Text style={styles.mutedText}>No profile information has been added for this section.</Text>}</View>; }

function RoleProfileTabs({token, userId, role, editable = false, hideUsername = false}: {token: string; userId: string; role: Role; editable?: boolean; hideUsername?: boolean}) { const tabs = profileTabsForRole(role); const [activeTab, setActiveTab] = useState(tabs[0].key); const [data, setData] = useState<Record<string, unknown>>({}); const [loading, setLoading] = useState(false); useEffect(() => { setLoading(true); getProfileTab(token, userId, activeTab).then(response => setData(response.data || {})).catch(() => setData({})).finally(() => setLoading(false)); }, [token, userId, activeTab]); return <View style={styles.profileTabsCard}><Text style={styles.profileTabsTitle}>Profile information</Text><Text style={styles.profileTabsHint}>Swipe horizontally to view all role-specific sections</Text><ScrollView horizontal showsHorizontalScrollIndicator contentContainerStyle={styles.profileTabRow}>{tabs.map(tab => <Pressable key={tab.key} style={[styles.profileTabButton, activeTab === tab.key && styles.profileTabButtonActive]} onPress={() => setActiveTab(tab.key)}><Text style={[styles.profileTabButtonText, activeTab === tab.key && styles.profileTabButtonTextActive]}>{tab.label}</Text></Pressable>)}</ScrollView>{loading ? <ActivityIndicator color={colors.primary} style={styles.profileTabLoader} /> : <ProfileTabData data={data} editable={editable} hideUsername={hideUsername} onChange={setData} />}</View>; }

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
  const [picture, setPicture] = useState<string | null>(null);
  const tabs = profileTabsForRole(role);

  useEffect(() => {
    let active = true;
    getUserDetail(token, userId)
      .then(detail => {
        if (active && detail.user?.profilePicture) {
          const initial = detail.user.profilePicture;
          setPicture(previous => previous || initial);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [token, userId]);

  const pickImage = async () => {
    try {
      const result = await launchImageLibrary({
        mediaType: 'photo',
        selectionLimit: 1,
      });
      const asset = result.assets?.[0];
      if (!asset?.uri) return;
      const uploaded = await uploadProfileImage(token, {
        uri: asset.uri,
        name: asset.fileName || 'profile-' + Date.now() + '.jpg',
        type: asset.type || 'image/jpeg',
      });
      setPicture(uploaded.profilePicture || picture);
      Alert.alert('Profile image updated', 'Your profile image was saved.');
    } catch (error) {
      Alert.alert(
        'Image upload failed',
        error instanceof Error ? error.message : 'Please try again.',
      );
    }
  };
  const save = async () => {
    try {
      if (await editor.save()) {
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
  const finish = () => {
    if (!editor.hasEdits) {
      onDone();
      return;
    }
    Alert.alert(
      'Discard unsaved changes?',
      'You have unsaved edits in your profile.',
      [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: onDone },
      ],
    );
  };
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
        <View style={styles.profileAvatar}>
          {picture ? (
            <Image
              source={{ uri: mediaUrl(picture) }}
              style={styles.profileAvatarImage}
            />
          ) : (
            <Text style={styles.profileAvatarText}>{roleInitial(role)}</Text>
          )}
        </View>
        <Pressable style={styles.secondaryButton} onPress={pickImage}>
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
            disabled={editor.saving}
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
        <ProfileTabData
          key={editor.activeTab}
          data={editor.data}
          editable={!editor.saving}
          onChange={editor.edit}
        />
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
          disabled={editor.saving}
        >
          <Text style={styles.secondaryButtonText}>Done</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          style={[
            styles.primaryButtonSmall,
            !editor.canSave && styles.buttonDisabled,
          ]}
          disabled={!editor.canSave}
          onPress={save}
        >
          <Text style={styles.primaryButtonText}>
            {editor.saving ? 'Saving…' : 'Save section'}
          </Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}

function ProfilePostsScreen({token, viewerId, profileUserId}: {token: string; viewerId: string; profileUserId: string; onOpenProfile?: (id: string) => void}) { const [posts, setPosts] = useState<RemotePost[]>([]); useEffect(() => { getPosts(token, viewerId, {ownerId: profileUserId, fromPage: 'profilePosts'}).then(response => setPosts(response.posts || [])).catch(() => setPosts([])); }, [token, viewerId, profileUserId]); return <ScrollView contentContainerStyle={styles.screenPad}><Text style={styles.screenHeading}>Posts</Text><Text style={styles.screenSubheading}>Posts published by this profile.</Text>{posts.length ? posts.map((post, index) => <RemotePostCard key={post._id || index} post={post} token={token} userId={viewerId} />) : <View style={styles.emptyState}><Text style={styles.emptyTitle}>No posts available</Text><Text style={styles.mutedText}>This profile has no visible posts.</Text></View>}</ScrollView>; }

function ProfileCollectionScreen({token, viewerId, profileUserId, section}: {token: string; viewerId: string; profileUserId: string; section: string}) { const [posts, setPosts] = useState<RemotePost[]>([]); const [people, setPeople] = useState<Array<{id: string; name: string; role: Role; picture?: string | null}>>([]); useEffect(() => { setPeople([]); if (['Followings', 'Followers', 'Friends'].includes(section)) { getRelationIds(token, profileUserId, section.toLowerCase() as 'friends' | 'following' | 'followers').then(ids => Promise.all(ids.map((id: string) => getUserDetail(token, id, viewerId).then(detail => ({id, name: detail.user?.fullName || detail.user?.username || 'Thinkers member', role: (detail.user?.user_role || detail.user?.role || 'Socializer') as Role, picture: detail.user?.profilePicture})).catch(() => null))).then(items => setPeople(items.filter(Boolean) as Array<{id: string; name: string; role: Role; picture?: string | null}>))).catch(() => setPeople([])); return; } const request = section === 'Saved' ? getSavedPosts(token, viewerId, profileUserId) : section === 'Blogs' ? getPosts(token, viewerId, {ownerId: profileUserId, type: 'Blog', fromPage: 'profileBlogs'}) : section === 'Photos' ? getPosts(token, viewerId, {ownerId: profileUserId, contentType: 'picture', fromPage: 'profilePhotos'}) : section === 'Audio' ? getPosts(token, viewerId, {ownerId: profileUserId, contentType: 'audio', fromPage: 'profileAudios'}) : section === 'Videos' ? getPosts(token, viewerId, {ownerId: profileUserId, contentType: 'video', fromPage: 'profileVideos'}) : getPosts(token, viewerId, {ownerId: profileUserId, fromPage: 'profilePosts'}); request.then(response => setPosts(response.posts || [])).catch(() => setPosts([])); }, [token, viewerId, profileUserId, section]); return <ScrollView contentContainerStyle={styles.screenPad}><Text style={styles.screenHeading}>{section}</Text><Text style={styles.screenSubheading}>{section} for this profile.</Text>{people.length ? people.map(person => <View key={person.id} style={styles.card}><Avatar name={person.name} role={person.role} profilePicture={person.picture} /><Text style={styles.postName}>{person.name}</Text><Text style={styles.mutedText}>{roleInitial(person.role)} · {person.role}</Text></View>) : posts.length ? posts.map((post, index) => <RemotePostCard key={post._id || index} post={post} token={token} userId={viewerId} />) : <View style={styles.emptyState}><Text style={styles.emptyTitle}>No {section.toLowerCase()} available</Text><Text style={styles.mutedText}>This profile has no visible {section.toLowerCase()}.</Text></View>}</ScrollView>; }



function LiveVideoScreen({token, userId}: {token: string; userId: string}) { const [posts, setPosts] = useState<RemotePost[]>([]); useEffect(() => { getPosts(token, userId, {contentType: 'video', fromPage: 'profileVideos'}).then(response => setPosts(response.posts || [])).catch(() => setPosts([])); }, [token, userId]); return <ScrollView contentContainerStyle={styles.screenPad}><Text style={styles.screenHeading}>Thinkers Video</Text><Text style={styles.screenSubheading}>Real videos shared by the Thinkers community.</Text>{posts.length ? posts.map((post, index) => <RemotePostCard key={post._id || index} post={post} token={token} userId={userId} />) : <View style={styles.emptyState}><Text style={styles.emptyTitle}>No videos available</Text><Text style={styles.mutedText}>Published videos will appear here.</Text></View>}</ScrollView>; }

function LiveMediaScreen({token, userId}: {token: string; userId: string}) { const [posts, setPosts] = useState<RemotePost[]>([]); useEffect(() => { Promise.all([getPosts(token, userId, {contentType: 'picture'}), getPosts(token, userId, {contentType: 'audio'})]).then(([pictures, audio]) => setPosts([...(pictures.posts || []), ...(audio.posts || [])])).catch(() => setPosts([])); }, [token, userId]); return <ScrollView contentContainerStyle={styles.screenPad}><Text style={styles.screenHeading}>Photos / Audio</Text><Text style={styles.screenSubheading}>Real photos and audio shared by the Thinkers community.</Text>{posts.length ? posts.map((post, index) => <RemotePostCard key={post._id || index} post={post} token={token} userId={userId} />) : <View style={styles.emptyState}><Text style={styles.emptyTitle}>No media available</Text><Text style={styles.mutedText}>Published photos and audio will appear here.</Text></View>}</ScrollView>; }

function LiveBlogScreen({token, userId}: {token: string; userId: string}) { const [posts, setPosts] = useState<RemotePost[]>([]); useEffect(() => { Promise.all([getPosts(token, userId, {type: 'Blog'}), getPosts(token, userId, {type: 'Article'})]).then(([blogs, articles]) => setPosts([...(blogs.posts || []), ...(articles.posts || [])])).catch(() => setPosts([])); }, [token, userId]); return <ScrollView contentContainerStyle={styles.screenPad}><Text style={styles.screenHeading}>Blog Articles</Text><Text style={styles.screenSubheading}>Real long-form ideas, research, and opportunities.</Text>{posts.length ? posts.map((post, index) => <RemotePostCard key={post._id || index} post={post} token={token} userId={userId} />) : <View style={styles.emptyState}><Text style={styles.emptyTitle}>No articles available</Text><Text style={styles.mutedText}>Published blogs and articles will appear here.</Text></View>}</ScrollView>; }

function ActionUsersModal({visible, postId, token, action, onClose, onOpenProfile}: {visible: boolean; postId?: string; token: string; action: 'spread' | 'salute' | 'hate' | 'saved'; onClose: () => void; onOpenProfile?: (id: string) => void}) {
  const [users, setUsers] = useState<Array<{user_id: string; username?: string; fullName?: string; role?: string; user_role?: string; profilePicture?: string | null}>>([]);
  const [message, setMessage] = useState('Loading…');
  const insets = useSafeAreaInsets();
  useEffect(() => { if (!visible || !postId) return; setMessage('Loading…'); getActionUsers(token, postId, action).then(response => { setUsers(response.users || []); setMessage(response.users?.length ? '' : 'No people to show.'); }).catch(() => { setUsers([]); setMessage('Unable to load people who spread this post.'); }); }, [visible, postId, token, action]);
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}><View style={styles.actionUsersBackdrop}><View style={[styles.actionUsersPanel, {paddingBottom: insets.bottom + 18}]}><View style={styles.actionUsersHeader}><Text style={styles.sectionTitle}>People who {action === 'spread' ? 'spread' : action === 'salute' ? 'saluted' : action === 'hate' ? 'hated' : 'saved'} this post</Text><Pressable style={styles.actionUsersClose} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close spread users"><Text style={styles.actionUsersCloseText}>×</Text></Pressable></View>{message ? <Text style={styles.mutedText}>{message}</Text> : null}<ScrollView>{users.map(user => <Pressable key={user.user_id} style={styles.actionUserRow} onPress={() => { onClose(); onOpenProfile?.(user.user_id); }}><Avatar name={user.fullName || user.username || 'Thinkers member'} role={(user.user_role || user.role || 'Socializer') as Role} profilePicture={user.profilePicture} /><View><Text style={styles.postName}>{user.fullName || user.username || 'Thinkers member'}</Text><Text style={styles.mutedText}>{roleInitial((user.user_role || user.role || 'Socializer') as Role)} · {user.user_role || user.role || 'Socializer'}</Text></View></Pressable>)}</ScrollView></View></View></Modal>;
}

function MediaViewer({visible, uri, onClose}: {visible: boolean; uri: string; onClose: () => void}) {
  const [scale, setScale] = useState(1);
  useEffect(() => { if (!visible) setScale(1); }, [visible]);
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
    <View style={styles.mediaViewer}>
      <Pressable style={styles.mediaViewerClose} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close image viewer"><Text style={styles.mediaViewerCloseText}>×</Text></Pressable>
      <ScrollView contentContainerStyle={styles.mediaViewerScroll} maximumZoomScale={3} minimumZoomScale={1} centerContent showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}>
        <Image source={{uri}} style={[styles.mediaViewerImage, {transform: [{scale}]}]} resizeMode="contain" />
      </ScrollView>
      <View style={styles.zoomControls}><Pressable style={styles.zoomButton} onPress={() => setScale(value => Math.min(3, value + 0.5))}><Text style={styles.zoomButtonText}>＋</Text></Pressable><Text style={styles.zoomLabel}>{Math.round(scale * 100)}%</Text><Pressable style={styles.zoomButton} onPress={() => setScale(value => Math.max(1, value - 0.5))}><Text style={styles.zoomButtonText}>－</Text></Pressable><Pressable style={styles.zoomReset} onPress={() => setScale(1)}><Text style={styles.zoomResetText}>Reset</Text></Pressable></View>
    </View>
  </Modal>;
}

function RemotePostCard({post, token, userId}: {post: RemotePost; token: string; userId: string}) { return <PostCard post={toPostCard(post)} token={token} userId={userId} />; }

function EmergencyScreen() { return <ScrollView contentContainerStyle={styles.screenPad}><Text style={styles.screenHeading}>Emergency services</Text><Text style={styles.screenSubheading}>Quick access to emergency support. Location and contact permissions will be requested only when needed.</Text><View style={styles.emergencyPanel}><Text style={styles.emergencyPanelTitle}>Need immediate help?</Text><Text style={styles.mutedText}>Choose a service to continue.</Text>{['Call local emergency services', 'Share your location with a trusted contact', 'Contact Thinkers support'].map(item => <Pressable key={item} style={styles.emergencyOption} onPress={() => Alert.alert('Confirmation required', item)}><Text style={styles.postName}>{item}</Text><Text style={styles.linkText}>Continue →</Text></Pressable>)}</View></ScrollView>; }
function LiveSettingsScreen({token, userId}: {token: string; userId: string}) { const [loaded, setLoaded] = useState(false); useEffect(() => { getPrivacy(token, userId).finally(() => setLoaded(true)); }, [token, userId]); return <ScrollView contentContainerStyle={styles.screenPad}><Text style={styles.screenHeading}>Settings</Text><Text style={styles.screenSubheading}>Privacy, security, notifications, language, and account controls.</Text><View style={styles.card}><Text style={styles.postName}>Privacy settings</Text><Text style={styles.mutedText}>{loaded ? 'Your privacy settings are connected to your Thinkers account.' : 'Loading account privacy settings…'}</Text></View><View style={styles.card}><Text style={styles.postName}>Security</Text><Text style={styles.mutedText}>JWT-protected API session with secure local persistence.</Text></View><View style={styles.card}><Text style={styles.postName}>Application</Text><Text style={styles.mutedText}>ThinkerSocial · Production API</Text></View></ScrollView>; }

function SimpleScreen({title, text}: {title: string; text: string}) { return <View style={styles.emptyState}><Text style={styles.screenHeading}>{title}</Text><Text style={styles.mutedText}>{text}</Text></View>; }

function BottomNav({screen, onNavigate}: {screen: Screen; onNavigate: (screen: Screen) => void}) { const items: Array<{screen: Screen; label: string; icon: string}> = [{screen: 'home', label: 'Home', icon: '⌂'}, {screen: 'search', label: 'Search', icon: '⌕'}, {screen: 'create', label: 'Create', icon: '+'}, {screen: 'messages', label: 'Messages', icon: '✉'}, {screen: 'notifications', label: 'Alerts', icon: '♧'}, {screen: 'profile', label: 'Profile', icon: '◯'}]; return <View style={styles.bottomNav}>{items.map(item => <Pressable key={item.screen} style={styles.bottomItem} onPress={() => onNavigate(item.screen)}><Text style={[styles.bottomIcon, screen === item.screen && styles.bottomActive]}>{item.icon}</Text><Text style={[styles.bottomLabel, screen === item.screen && styles.bottomActive]}>{item.label}</Text></Pressable>)}</View>; }

function Drawer({role, profilePicture, selected, onClose, onNavigate, onLogout}: {role: Role; profilePicture?: string | null; selected: Screen; onClose: () => void; onNavigate: (screen: Screen) => void; onLogout: () => void}) { return <View style={styles.drawerOverlay}><Pressable style={styles.drawerScrim} onPress={onClose} /><View style={styles.drawer}><View style={styles.drawerHeader}><Avatar name="You" role={role} profilePicture={profilePicture} small /><View><Text style={styles.drawerTitle}>Thinkers</Text><Text style={[styles.drawerRole, {color: colors.roles[role]}]}>{roleInitial(role)} · {role}</Text></View><Pressable onPress={onClose}><Text style={styles.close}>×</Text></Pressable></View><ScrollView>{menuItems.map(item => <Pressable key={item.screen} style={[styles.drawerItem, selected === item.screen && styles.drawerItemActive]} onPress={() => onNavigate(item.screen)}><Text style={styles.drawerIcon}>{item.icon}</Text><Text style={styles.drawerLabel}>{item.label}</Text></Pressable>)}<Pressable style={styles.drawerItem} onPress={onLogout}><Text style={styles.drawerIcon}>↪</Text><Text style={styles.drawerLabel}>Logout</Text></Pressable></ScrollView></View></View>; }

function RolePill({role, active, onPress}: {role: Role; active: boolean; onPress: () => void}) { return <Pressable onPress={onPress} style={[styles.rolePill, active && {borderColor: colors.roles[role], backgroundColor: `${colors.roles[role]}18`}]}><Text style={[styles.rolePillText, active && {color: colors.roles[role]}]}>{role}</Text></Pressable>; }
function Field({label, value, onChangeText, placeholder, secureTextEntry, keyboardType}: {label: string; value: string; onChangeText: (value: string) => void; placeholder: string; secureTextEntry?: boolean; keyboardType?: 'default' | 'email-address'}) { return <View><Text style={styles.fieldLabel}>{label}</Text><TextInput style={styles.input} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor="#98A2B3" secureTextEntry={secureTextEntry} keyboardType={keyboardType} autoCapitalize="none" /></View>; }

const styles = StyleSheet.create({
  avatarRing: {borderWidth: 1},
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
  card: {backgroundColor: colors.surface, borderRadius: 16, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: colors.border}, postHeaderRow: {flexDirection: 'row', alignItems: 'center', marginBottom: 10}, postHeader: {flexDirection: 'row', alignItems: 'center'}, postHeaderAuthor: {flex: 1, minWidth: 0}, postName: {fontSize: 14, fontWeight: '800', color: colors.navy}, postMeta: {fontSize: 11, color: colors.muted, marginTop: 3}, postTypeLabel: {fontSize: 11, color: colors.primary, fontWeight: '800', marginTop: 3}, moreButton: {marginLeft: 6, paddingHorizontal: 2, paddingVertical: 4, width: 30, alignItems: 'center', justifyContent: 'center'}, more: {color: colors.muted, fontWeight: '800', letterSpacing: 1}, postText: {fontSize: 14, color: colors.text, lineHeight: 20}, postLink: {color: colors.primary, textDecorationLine: 'underline'}, readMore: {color: colors.primary, fontWeight: '800', fontSize: 12, marginTop: 6}, actionRow: {flexDirection: 'row', justifyContent: 'space-between', marginTop: 14, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#F0F1F4'}, action: {fontSize: 12, color: colors.muted, fontWeight: '700'}, commentBox: {marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border}, commentInput: {backgroundColor: colors.background, borderRadius: 10, paddingHorizontal: 12, minHeight: 42, color: colors.text}, commentButton: {alignSelf: 'flex-end', backgroundColor: colors.primary, borderRadius: 9, paddingHorizontal: 16, paddingVertical: 9, marginTop: 7}, commentButtonText: {color: colors.surface, fontWeight: '800'}, commentText: {fontSize: 12, color: colors.text, lineHeight: 17, marginTop: 9}, commentAuthor: {fontWeight: '800', color: colors.navy}, profileDataCard: {backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 14, marginTop: 14}, profileDataRow: {flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border}, profileDataLabel: {fontSize: 12, color: colors.muted, fontWeight: '700'}, profileDataValue: {fontSize: 12, color: colors.text, maxWidth: '58%', textAlign: 'right'}, profileDataValueWide: {fontSize: 13, color: colors.text, lineHeight: 19}, profileTabsCard: {backgroundColor: colors.surface, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, marginTop: 14}, profileTabRow: {gap: 8, paddingVertical: 4}, profileTabButton: {paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10, backgroundColor: '#EEF0F6'}, profileTabButtonActive: {backgroundColor: colors.primary}, profileTabButtonText: {fontSize: 11, color: colors.text, fontWeight: '700'}, profileTabButtonTextActive: {color: colors.surface}, profileTabLoader: {marginVertical: 22}, profileTabData: {marginTop: 10}, profileFieldBlock: {paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: colors.border}, profileFieldInput: {backgroundColor: colors.background, borderRadius: 9, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, minHeight: 42, marginTop: 5, color: colors.text}, editProfileImage: {alignItems: 'center', marginVertical: 10}, mediaPlaceholder: {height: 130, backgroundColor: '#DDE5F8', borderRadius: 12, justifyContent: 'center', alignItems: 'center', marginTop: 12}, remoteImage: {width: '100%', height: 220, borderRadius: 12, marginTop: 12, backgroundColor: '#EEF0F6'}, mediaViewer: {flex: 1, backgroundColor: 'rgba(0,0,0,0.96)'}, mediaViewerScroll: {flexGrow: 1, justifyContent: 'center', alignItems: 'center'}, mediaViewerImage: {width: 360, height: 520}, mediaViewerClose: {position: 'absolute', zIndex: 2, top: 18, right: 18, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.18)', alignItems: 'center', justifyContent: 'center'}, mediaViewerCloseText: {fontSize: 32, lineHeight: 36, color: colors.surface, fontWeight: '300'}, zoomControls: {position: 'absolute', bottom: 24, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: 'rgba(255,255,255,0.14)', borderRadius: 24, padding: 6}, zoomButton: {width: 38, height: 38, borderRadius: 19, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center'}, zoomButtonText: {fontSize: 24, lineHeight: 27, color: colors.navy}, zoomLabel: {minWidth: 48, textAlign: 'center', color: colors.surface, fontWeight: '800'}, zoomReset: {paddingHorizontal: 10, paddingVertical: 9}, zoomResetText: {color: colors.surface, fontWeight: '800'}, remoteVideo: {width: '100%', height: 220, borderRadius: 12, marginTop: 12, backgroundColor: '#101828'}, audioPlayer: {width: '100%', height: 64, marginTop: 12, backgroundColor: '#EEF0F6'}, videoLarge: {height: 190, backgroundColor: '#CBD5F4', borderRadius: 16, justifyContent: 'center', alignItems: 'center', marginVertical: 14}, playCircle: {fontSize: 34, color: colors.primary}, mediaText: {fontSize: 12, color: colors.navy, fontWeight: '800', marginTop: 6}, blogPreview: {backgroundColor: '#FFF6E9', padding: 12, borderRadius: 12, marginTop: 12}, blogTitle: {fontSize: 14, color: colors.navy, fontWeight: '800'}, blogText: {fontSize: 12, color: colors.muted, marginTop: 4},
  searchInput: {backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 14, height: 46, color: colors.text, marginBottom: 18}, input: {backgroundColor: colors.surface, borderRadius: 12, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 13, minHeight: 46, color: colors.text, marginBottom: 14}, multiline: {minHeight: 120, paddingTop: 12}, fieldLabel: {fontSize: 12, fontWeight: '800', color: colors.navy, marginBottom: 7, marginTop: 8}, chipRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 10}, chip: {backgroundColor: '#EEF0F6', borderRadius: 99, paddingHorizontal: 11, paddingVertical: 8, fontSize: 11, color: colors.text, fontWeight: '700'}, filterCard: {backgroundColor: colors.surface, borderRadius: 14, borderWidth: 1, borderColor: colors.border, padding: 13, gap: 13}, filterText: {fontSize: 13, color: colors.text}, buttonRow: {flexDirection: 'row', gap: 10, marginTop: 8}, primaryButtonSmall: {flex: 1, backgroundColor: colors.action, paddingVertical: 14, borderRadius: 12, alignItems: 'center'}, secondaryButton: {borderWidth: 1, borderColor: colors.primary, paddingVertical: 13, borderRadius: 12, alignItems: 'center', paddingHorizontal: 20}, secondaryButtonText: {color: colors.primary, fontWeight: '800'}, infoBox: {backgroundColor: '#E8F2FF', padding: 12, borderRadius: 12, marginBottom: 8}, infoText: {fontSize: 12, color: colors.navy, lineHeight: 18},
  groupTitle: {fontSize: 13, fontWeight: '800', color: colors.navy, paddingVertical: 10}, messageRow: {backgroundColor: colors.surface, borderRadius: 14, padding: 12, flexDirection: 'row', alignItems: 'center', marginBottom: 8, borderWidth: 1, borderColor: colors.border}, onlineDot: {position: 'absolute', width: 10, height: 10, borderRadius: 5, backgroundColor: colors.success, bottom: 0, right: 1, borderWidth: 2, borderColor: colors.surface}, mutedText: {fontSize: 12, color: colors.muted, lineHeight: 18}, composer: {paddingVertical: 10, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center'}, composerInput: {flex: 1, backgroundColor: colors.background, borderRadius: 22, paddingHorizontal: 15, height: 44, color: colors.text}, sendButton: {width: 42, height: 42, borderRadius: 21, backgroundColor: colors.primary, justifyContent: 'center', alignItems: 'center', marginLeft: 8}, sendText: {color: colors.surface, fontSize: 18},
  notificationRow: {backgroundColor: colors.surface, borderRadius: 14, padding: 13, flexDirection: 'row', alignItems: 'center', marginBottom: 8, borderWidth: 1, borderColor: colors.border}, notificationIcon: {fontSize: 22, color: colors.primary, marginRight: 12}, unreadDot: {width: 8, height: 8, borderRadius: 4, backgroundColor: colors.action}, emergencyButton: {borderWidth: 1, borderColor: colors.danger, borderRadius: 12, padding: 14, alignItems: 'center', marginTop: 18}, emergencyText: {color: colors.danger, fontWeight: '800'}, emptyState: {padding: 26, alignItems: 'center', justifyContent: 'center', flex: 1}, emptyTitle: {fontSize: 18, fontWeight: '800', color: colors.navy, marginBottom: 6},
  profileHero: {backgroundColor: colors.surface, borderRadius: 18, alignItems: 'center', padding: 20, borderWidth: 1, borderColor: colors.border}, profileAvatar: {width: 88, height: 88, borderRadius: 44, borderWidth: 4, backgroundColor: '#EEF0FF', justifyContent: 'center', alignItems: 'center', marginBottom: 10}, profileAvatarImage: {width: '100%', height: '100%', borderRadius: 44}, profileAvatarText: {fontSize: 32, color: colors.primary, fontWeight: '800'}, profileGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 9}, profileItem: {width: '48%', backgroundColor: colors.surface, borderRadius: 14, padding: 13, borderWidth: 1, borderColor: colors.border}, profileItemIcon: {fontSize: 20, color: colors.primary}, profileItemText: {fontSize: 13, color: colors.navy, fontWeight: '800', marginTop: 5, marginBottom: 3}, upgradeCard: {backgroundColor: '#E9ECFF', padding: 16, borderRadius: 16, marginTop: 16, marginBottom: 14}, upgradeTitle: {fontSize: 16, color: colors.primaryDark, fontWeight: '800', marginBottom: 4}, mediaGrid: {flexDirection: 'row', flexWrap: 'wrap', gap: 10}, mediaTile: {width: '48%', backgroundColor: colors.surface, borderRadius: 14, padding: 18, borderWidth: 1, borderColor: colors.border, minHeight: 130}, mediaTileIcon: {fontSize: 30, color: colors.primary, marginBottom: 14}, emergencyPanel: {backgroundColor: colors.surface, borderRadius: 16, padding: 15, borderWidth: 1, borderColor: colors.border}, emergencyPanelTitle: {fontSize: 18, fontWeight: '800', color: colors.navy, marginBottom: 5}, emergencyOption: {paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center'},
  loadMoreButton: {alignSelf: 'center', backgroundColor: colors.primary, borderRadius: 12, paddingHorizontal: 24, paddingVertical: 12, marginVertical: 10}, loadMoreText: {color: colors.surface, fontWeight: '800'}, spreadAction: {flexDirection: 'row', alignItems: 'center', gap: 3}, actionCount: {fontSize: 12, color: colors.primary, fontWeight: '800', paddingHorizontal: 3}, actionUsersBackdrop: {flex: 1, backgroundColor: 'rgba(0,0,0,0.45)', justifyContent: 'flex-end'}, actionUsersPanel: {maxHeight: '72%', backgroundColor: colors.surface, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18}, actionUsersHeader: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'}, actionUsersClose: {width: 38, height: 38, borderRadius: 19, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center'}, actionUsersCloseText: {fontSize: 28, lineHeight: 31, color: colors.surface, fontWeight: '300'}, actionUserRow: {flexDirection: 'row', alignItems: 'center', paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colors.border},
  bottomNav: {height: 70, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.surface, flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center'}, bottomItem: {alignItems: 'center', minWidth: 45}, bottomIcon: {fontSize: 20, color: colors.muted, marginBottom: 3}, bottomLabel: {fontSize: 10, color: colors.muted, fontWeight: '700'}, bottomActive: {color: colors.primary, fontWeight: '900'},
  drawerOverlay: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, flexDirection: 'row', zIndex: 20}, drawerScrim: {flex: 1, backgroundColor: 'rgba(0,0,0,0.35)'}, drawer: {width: '82%', backgroundColor: colors.surface, paddingTop: 24, paddingHorizontal: 16, elevation: 8}, drawerHeader: {flexDirection: 'row', alignItems: 'center', paddingBottom: 18, borderBottomWidth: 1, borderBottomColor: colors.border, marginBottom: 8}, profileAvatarSmall: {width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', marginRight: 10}, drawerTitle: {fontSize: 18, fontWeight: '800', color: colors.navy}, drawerRole: {fontSize: 11, fontWeight: '800', marginTop: 2}, close: {fontSize: 26, color: colors.muted, marginLeft: 'auto'}, drawerItem: {flexDirection: 'row', alignItems: 'center', paddingVertical: 13, paddingHorizontal: 10, borderRadius: 10}, drawerItemActive: {backgroundColor: '#EEF0FF'}, drawerIcon: {width: 28, fontSize: 19, color: colors.primary}, drawerLabel: {fontSize: 14, color: colors.navy, fontWeight: '700'},
  authRoot: {flex: 1, backgroundColor: colors.background}, authScroll: {padding: 22, paddingTop: 42, alignItems: 'stretch'}, logoImage: {alignSelf: 'center', width: 190, height: 82, marginBottom: 8}, brand: {fontSize: 30, color: colors.navy, fontWeight: '900', textAlign: 'center', marginTop: 4}, authWelcome: {fontSize: 14, color: colors.muted, textAlign: 'center', marginTop: 6, marginBottom: 22}, authCard: {backgroundColor: colors.surface, borderRadius: 20, padding: 18, borderWidth: 1, borderColor: colors.border}, title: {fontSize: 24, color: colors.navy, fontWeight: '800', marginBottom: 10}, primaryButton: {backgroundColor: colors.action, borderRadius: 12, paddingVertical: 14, alignItems: 'center', marginTop: 6, marginBottom: 10}, buttonDisabled: {opacity: 0.65}, primaryButtonText: {color: colors.surface, fontSize: 14, fontWeight: '800'}, linkText: {color: colors.primary, fontWeight: '800', textAlign: 'center', paddingVertical: 8}, switchText: {color: colors.navy, textAlign: 'center', fontWeight: '700', marginTop: 10}, roleRow: {flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4}, rolePill: {borderWidth: 1, borderColor: colors.border, borderRadius: 99, paddingHorizontal: 11, paddingVertical: 9, backgroundColor: colors.surface}, rolePillText: {fontSize: 11, color: colors.text, fontWeight: '700'}, roleDescription: {fontSize: 12, color: colors.muted, lineHeight: 18, marginBottom: 6}, authFooter: {fontSize: 11, color: colors.muted, textAlign: 'center', marginTop: 18},
});

function App() {
  return <SafeAreaProvider><AppContent /></SafeAreaProvider>;
}

export default App;
