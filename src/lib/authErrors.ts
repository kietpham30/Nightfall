import { tr } from './lang'

const messages: Record<string, [string, string]> = {
  'Invalid login credentials': ['Incorrect email or password.', 'Email hoặc mật khẩu không đúng.'],
  'Email not confirmed': [
    'Please confirm your email address before signing in.',
    'Vui lòng xác nhận email trước khi đăng nhập.',
  ],
  'User already registered': [
    'An account with this email already exists.',
    'Email này đã có tài khoản.',
  ],
  'Password should be at least 6 characters': [
    'Password must be at least 8 characters.',
    'Mật khẩu phải có ít nhất 8 ký tự.',
  ],
  'New password should be different from the old password': [
    'The new password must differ from the old one.',
    'Mật khẩu mới phải khác mật khẩu cũ.',
  ],
  'Auth session missing': [
    'This reset link has expired. Request a new one.',
    'Liên kết đặt lại đã hết hạn. Hãy yêu cầu liên kết mới.',
  ],
  'is invalid': [
    'That email address is not valid.',
    'Địa chỉ email không hợp lệ.',
  ],
  'For security purposes, you can only request this after': [
    'Too many attempts. Please wait a moment and try again.',
    'Bạn thử quá nhiều lần. Vui lòng đợi một lát rồi thử lại.',
  ],
}

export function mapAuthError(message: string): string {
  for (const [key, friendly] of Object.entries(messages)) {
    if (message.toLowerCase().includes(key.toLowerCase())) return tr(friendly[0], friendly[1])
  }
  return message
}
