export const colors = {
  primary: '#646CFF',
  primaryDark: '#4E56D9',
  action: '#007BFF',
  navy: '#213547',
  text: '#333333',
  muted: '#667085',
  border: '#E5E7EB',
  background: '#F7F8FC',
  surface: '#FFFFFF',
  danger: '#F44336',
  success: '#4CAF50',
  warning: '#FF9800',
  roles: {
    Socializer: '#4CAF50',
    Researcher: '#FF9800',
    Investor: '#F44336',
  },
} as const;

export type Role = keyof typeof colors.roles;

export const roleCopy: Record<Role, {tagline: string; description: string}> = {
  Socializer: {
    tagline: 'Connect. Share. Create Memories.',
    description: 'Share experiences, build friendships, and join meaningful conversations.',
  },
  Researcher: {
    tagline: 'Research. Innovate. Grow.',
    description: 'Publish research, collaborate with experts, and find funding opportunities.',
  },
  Investor: {
    tagline: 'Discover. Invest. Empower.',
    description: 'Discover promising ventures, evaluate opportunities, and support innovation.',
  },
};

