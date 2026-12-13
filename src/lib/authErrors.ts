const messages: Record<string, string> = {
  'Invalid login credentials': 'Incorrect email or password.',
  'Email not confirmed': 'Please confirm your email address before signing in.',
  'User already registered': 'An account with this email already exists.',
  'Password should be at least 6 characters': 'Password must be at least 8 characters.',
  'For security purposes, you can only request this after':
    'Too many attempts. Please wait a moment and try again.',
}

export function mapAuthError(message: string): string {
  for (const [key, friendly] of Object.entries(messages)) {
    if (message.toLowerCase().includes(key.toLowerCase())) return friendly
  }
  return message
}
