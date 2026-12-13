import type { RoleCategory } from './roles'

type RoleVi = {
  description: string
  winCondition: string
  abilities: string[]
}

export const CATEGORY_LABELS_VI: Record<RoleCategory, string> = {
  common: 'Dân thường',
  investigation: 'Điều tra',
  protection: 'Bảo vệ',
  killing: 'Sát thương',
  support: 'Hỗ trợ',
  social: 'Xã hội',
  survival: 'Sinh tồn',
  utility: 'Tiện ích',
  conversion: 'Chuyển hóa',
}

export const ROLES_VI: Record<string, RoleVi> = {
  villager: {
    description: 'Không phép thuật, chỉ có bản năng. Tiếng nói và lá phiếu là vũ khí của bạn.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Bỏ phiếu vào ban ngày', 'Không có kỹ năng ban đêm'],
  },
  seer: {
    description: 'Mỗi đêm, nhìn thấu một linh hồn để biết phe thật của họ.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Soi một người mỗi đêm'],
  },
  guardian: {
    description:
      'Dựng kết giới vàng bảo vệ một người. Không thể bảo vệ cùng một người hai đêm liên tiếp.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Bảo vệ một người mỗi đêm', 'Không được lặp lại mục tiêu'],
  },
  alchemist: {
    description:
      'Mang theo một bình thuốc hồi phục và một lọ độc dược, mỗi thứ dùng được một lần.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Cứu một người một lần mỗi ván', 'Đầu độc một người một lần mỗi ván'],
  },
  hunter: {
    description: 'Khi ngã xuống, phát súng cuối cùng của bạn mang theo một người.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Phản đòn khi chết: chọn một nạn nhân'],
  },
  medium: {
    description: 'Giao tiếp với người đã khuất và có thể mang một lời nhắn trở về làng.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Nói chuyện với một người chết mỗi đêm'],
  },
  investigator: {
    description: 'Điều tra một người để tìm manh mối — chi tiết, nhưng đôi khi không trọn vẹn.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Điều tra một người để tìm manh mối'],
  },
  mayor: {
    description:
      'Chức vụ được bầu, không phải lá bài được chia. Làng bầu thị trưởng vào ngày đầu tiên; dây chuyền được đeo công khai và chuyển qua cuộc bầu mới nếu người giữ gục ngã.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Được bầu vào ngày đầu tiên', 'Lá phiếu trục xuất tính hai lần', 'Phá thế hòa phiếu'],
  },
  bodyguard: {
    description: 'Che chắn một người. Nếu họ bị tấn công, bạn chết thay.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Đỡ đòn tấn công nhắm vào người được chọn'],
  },
  tracker: {
    description: 'Theo dõi một người và biết họ đã ghé thăm ai trong đêm.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Theo dõi di chuyển của một người'],
  },
  oracle: {
    description: 'Nhận một gợi ý mơ hồ về phe của người được chọn.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Nhận một gợi ý về phe'],
  },
  detective: {
    description: 'Điều tra các sự kiện và mâu thuẫn còn sót lại sau đêm.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Phát hiện mâu thuẫn quanh một người'],
  },
  herbalist: {
    description: 'Pha chế thuốc giải có hạn, che chắn một người khỏi độc.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Phương thuốc bảo vệ có hạn'],
  },
  trapper: {
    description: 'Đặt bẫy lên một người; kẻ ghé thăm tiếp theo sẽ kích hoạt và bị lộ.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Đặt bẫy một người', 'Lộ diện kẻ ghé thăm tiếp theo'],
  },
  watcher: {
    description: 'Quan sát một người và biết mọi vị khách đã đến trong đêm.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Nhìn thấy khách của người được chọn'],
  },
  judge: {
    description:
      'Mỗi ván một lần, ngắt cuộc bỏ phiếu ban ngày để yêu cầu bỏ lại hoặc tha một người.',
    winCondition: 'Tiêu diệt mọi thế lực thù địch.',
    abilities: ['Mỗi ván một lần: buộc bỏ phiếu lại hoặc tha'],
  },
  werewolf: {
    description: 'Săn mồi cùng bầy dưới ánh trăng. Trò chuyện riêng, cùng nhau ra tay.',
    winCondition: 'Tiêu diệt làng và mọi thế lực khác.',
    abilities: ['Cả bầy bỏ phiếu chọn nạn nhân mỗi đêm', 'Trò chuyện riêng của ma sói'],
  },
  alpha_wolf: {
    description: 'Mỗi ván một lần, áp đặt nạn nhân thay cho lựa chọn của bầy.',
    winCondition: 'Tiêu diệt làng và mọi thế lực khác.',
    abilities: ['Mỗi ván một lần: đổi mục tiêu của bầy'],
  },
  shadow_wolf: {
    description: 'Khoác bóng tối: điều tra nhắm vào bạn luôn trả về kết quả vô tội giả.',
    winCondition: 'Tiêu diệt làng và mọi thế lực khác.',
    abilities: ['Bị động: hiện ra vô tội trước điều tra'],
  },
  corrupted_wolf: {
    description: 'Nguyền rủa một người mỗi đêm, làm hỏng kỹ năng kế tiếp của họ.',
    winCondition: 'Tiêu diệt làng và mọi thế lực khác.',
    abilities: ['Nguyền rủa hành động kế tiếp của một người'],
  },
  black_wolf: {
    description: 'Mỗi ván một lần, biến một dân làng thành ma sói.',
    winCondition: 'Tiêu diệt làng và mọi thế lực khác.',
    abilities: ['Mỗi ván một lần: chuyển hóa một dân làng'],
  },
  wolf_shaman: {
    description: 'Gieo kết quả điều tra sai lệch lên người được chọn.',
    winCondition: 'Tiêu diệt làng và mọi thế lực khác.',
    abilities: ['Làm sai lệch kết quả điều tra của một người'],
  },
  wolf_assassin: {
    description: 'Mỗi ván một lần, đánh dấu một người để ám sát im lặng, không thể tránh.',
    winCondition: 'Tiêu diệt làng và mọi thế lực khác.',
    abilities: ['Mỗi ván một lần: ám sát im lặng'],
  },
  jester: {
    description: 'Mục tiêu của bạn là giá treo cổ: hãy để làng bỏ phiếu trục xuất bạn và cười sau cùng.',
    winCondition: 'Thắng một mình nếu làng bỏ phiếu trục xuất bạn.',
    abilities: ['Không có kỹ năng ban đêm'],
  },
  survivor: {
    description: 'Không trung thành với ai ngoài chính mình. Hãy sống sót đến cuối.',
    winCondition: 'Sống sót đến khi ván kết thúc.',
    abilities: ['Không có kỹ năng ban đêm'],
  },
  cupid: {
    description: 'Đêm đầu tiên, buộc hai người thành một đôi tình nhân.',
    winCondition: 'Sống sót đến cuối ván.',
    abilities: ['Đêm đầu: se duyên hai người'],
  },
  thief: {
    description: 'Đầu ván, hoán đổi vai trò của bạn với một người khác.',
    winCondition: 'Hoàn thành điều kiện thắng của vai trò bạn đã lấy.',
    abilities: ['Hoán đổi vai trò khi bắt đầu ván'],
  },
  plague_bringer: {
    description: 'Lây nhiễm một người; dịch bệnh lan sang bất kỳ ai ghé thăm họ.',
    winCondition: 'Chứng kiến mọi thế lực khác gục ngã vì dịch bệnh.',
    abilities: ['Lây nhiễm một người', 'Dịch lan sang người ghé thăm'],
  },
  doppelganger: {
    description: 'Sao chép vai trò của một người đã chết mà bạn chọn ghé thăm.',
    winCondition: 'Thắng cùng phe của vai trò bạn đã sao chép.',
    abilities: ['Sao chép vai trò của một người đã chết'],
  },
  white_wolf: {
    description: 'Sói đơn độc không bầy. Bạn có thể săn đêm, nhưng tất cả đều là mồi.',
    winCondition: 'Là người cuối cùng còn sống.',
    abilities: ['Giết người ban đêm', 'Nhìn thấy bầy ma sói', 'Ma sói không thấy bạn'],
  },
  assassin: {
    description: 'Một lưỡi dao, một mục đích: là kẻ cuối cùng còn sống.',
    winCondition: 'Là người cuối cùng còn sống.',
    abilities: ['Giết người ban đêm'],
  },
  dictator: {
    description: 'Mỗi ván một lần, hủy cuộc bỏ phiếu của làng và tự định đoạt kết quả ngày hôm đó.',
    winCondition: 'Chứng kiến làng bị hủy diệt khi bạn còn sống.',
    abilities: ['Mỗi ván một lần: hủy bỏ phiếu'],
  },
  cult_leader: {
    description: 'Chiêu mộ một người vào giáo phái của bạn mỗi đêm.',
    winCondition: 'Cải đạo mọi người hoặc áp đảo số còn lại.',
    abilities: ['Chiêu mộ một người mỗi đêm'],
  },
  executioner: {
    description: 'Bạn được giao một mục tiêu. Hãy khiến họ bị trục xuất — bằng mọi giá.',
    winCondition: 'Đảm bảo mục tiêu được giao bị trục xuất bằng bỏ phiếu.',
    abilities: ['Được giao mục tiêu khi bắt đầu ván'],
  },
}
