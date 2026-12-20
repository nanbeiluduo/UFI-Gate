import {PanelsTopLeft,Type,Megaphone,Text,MousePointer2,Columns2,Minus,MoveVertical,Info,Phone,Clock3,CircleHelp,MapPin,ShieldCheck,Image,Wifi,Activity,ChartPie,Calendar,Timer,Globe,Radio,Network,Tag,ListOrdered,Quote,TriangleAlert,Headphones,Signpost,PartyPopper,LayoutGrid} from 'lucide-react'

export const kinds = {
  hero:['品牌横幅',PanelsTopLeft,'一键连接，畅享网络','欢迎使用访客 Wi-Fi'],
  notice:['公告',Megaphone,'请遵守公共网络使用规范'],
  image:['图片',Image,''], title:['标题',Type,'使用须知'],
  text:['正文',Text,'如有问题，请联系现场工作人员。'],
  button:['链接按钮',MousePointer2,'了解更多'],
  hours:['开放时间',Clock3,'每天 09:00 – 21:00'],
  contact:['联系前台',Phone,'需要帮助？请联系前台'],
  place:['地点',MapPin,'一楼 · 公共休息区'],
  faq:['常见问题',CircleHelp,'无法连接怎么办？','请断开 Wi-Fi 后重新连接。'],
  pair:['双列信息',Columns2,'访客专用','免费使用'],
  tip:['安全提示',ShieldCheck,'请注意保护个人信息'],
  container:['双列容器',LayoutGrid],divider:['分隔线',Minus],space:['留白',MoveVertical],
  network:['网络名称',Wifi,'当前网络'],status:['联网状态',Radio,'连接状态'],
  usage:['今日流量',Activity,'今日已用'],quota:['剩余配额',ChartPie,'今日剩余'],
  rate:['实时速率',Network,'上传与下载'],expiry:['到期时间',Timer,'有效期至'],
  address:['设备 IP',Globe,'本机地址'],date:['当天日期',Calendar,'今天'],
  badge:['标签',Tag,'免费 Wi-Fi'],quote:['引言',Quote,'让每一次连接都更简单。'],
  steps:['操作步骤',ListOrdered,'选择认证方式，按提示连接网络。'],
  info:['信息卡',Info,'连接后可查看今日流量。'],warning:['警告',TriangleAlert,'请勿分享登录凭据。'],
  support:['帮助',Headphones,'如需帮助请联系工作人员。'],
  guide:['引导',Signpost,'向下滑动，选择登录方式。'],welcome:['欢迎语',PartyPopper,'欢迎回来！']
}
export const palettes = ['#2364ea','#087f73','#7348cc','#bd5425','#23304a','#00678a']
export const variants = {wave:'涟漪',forest:'远山',glass:'棱镜',sunset:'日落',ink:'墨色',simple:'纯色'}
export const textures = {plain:'纯色',dots:'点阵',grid:'网格',waves:'水波',aurora:'极光',rings:'圆环',diagonal:'斜纹'}
export const templates = [
  ['城市蓝','欢迎连接访客网络','UFI-Gate · Guest Wi-Fi','notice','请勿将上网账号分享给他人','plain'],
  ['森林民宿','山野之间，自在相连','青林小院 · 住客专享','hours','前台服务时间 08:00 – 22:00','waves'],
  ['会议签到','今天，一起创造','设计交流日 · 会场网络','place','主会场 · 3F 星云厅','aurora'],
  ['落日咖啡','慢一拍，喝杯咖啡','Sunset Coffee','hours','周二至周日 10:00 – 20:00','diagonal'],
  ['午夜黑','保持连接','GUEST NETWORK','tip','请注意保护个人信息','dots'],
  ['共享空间','找到你的灵感','共享办公 · 访客专线','contact','如需延长使用时间，请联系前台','grid']
]
export const rule = () => ({id:'n'+Date.now().toString(36)+Math.random().toString(36).slice(2),mode:'banner'})
export function block(type, text = kinds[type][2], detail = kinds[type][3]) {
  const result = {type, text, detail}
  if (type === 'notice') result.notice = rule()
  if (type === 'hero') Object.assign(result,{variant:'wave',align:'center',ratio:'3:1'})
  if (type === 'container') result.children = []
  return result
}
export function template(i) {
  const [,title,sub,type,text,pattern] = templates[i]
  const t = window.UFITheme.fresh()
  t.accent = palettes[i]
  t.background = ['#f2f6fc','#ecf5f1','#f5f2ff','#fff6ec','#111925','#eff8fb'][i]
  t.pattern = pattern
  t.pages.login.before = [{...block('hero',title,sub),variant:Object.keys(variants)[i]},block(type,text)]
  t.pages.login.after = [block(i===1?'contact':'faq')]
  t.pages.waiting.before = [block('info','申请已提交，请保持网络连接。')]
  t.pages.success.before = [{type:'container',children:[block('usage'),block('quota')]}]
  t.pages.restricted.after = [block('support')]
  return t
}
export function sample(config, page) {
  return {title:config.Title,subtitle:config.Subtitle,portalLogo:config.PortalLogo,methods:config.Methods,
    contact:config.Contact,enabled:true,accent:config.Accent,
    request:page==='waiting'?{Status:'pending',Expires:Date.now()/1000+3600}:null,
    state:{status:({restricted:'blocked',success:'online'})[page] || 'guest',
      device:{IP:'192.168.77.103',DayUp:5242880,DayDown:52428800,Up:5242880,Down:52428800,Quota:{Daily:1073741824},RateUp:10240,RateDown:204800,Until:Math.round(Date.now()/1000)+3600}}}
}
