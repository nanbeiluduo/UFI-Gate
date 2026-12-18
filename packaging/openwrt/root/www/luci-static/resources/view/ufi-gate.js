'use strict';
'require view';
'require network';

return view.extend({
    load: function() { return network.getNetwork('lan'); },
    render: function(lan) {
        const ip = lan && lan.getIPAddr();
        if (!ip) return E('p', {}, '未检测到 LAN IPv4 地址，请检查网络设置。');
        const link = (label, port, path) => E('a', {
            class: 'btn cbi-button' + (port === 8081 && path === '/' ? ' cbi-button-action' : ''),
            style: 'border-radius:22px;padding:12px 18px', target: '_blank',
            rel: 'noopener noreferrer', href: 'http://' + ip + ':' + port + path
        }, label);
        return E('div', {}, [
            E('h2', {}, 'UFI-Gate 网闸'),
            E('div', {class:'cbi-section',style:'max-width:780px;padding:24px;border-radius:20px'}, [
                E('h3', {}, 'OpenWrt · ' + ip),
                E('p', {}, '首次安装请在可信网络中打开设置向导，创建管理员并保存恢复密钥。'),
                E('p', {style:'display:flex;flex-wrap:wrap;gap:8px;margin:16px 0'}, [link('首次设置',8081,'/install'), ' ', link('管理后台',8081,'/'), ' ', link('访客门户',8090,'/')]),
                E('p', {}, '在线升级请进入管理后台的「更新管理」，关闭认证后再安装。'),
                E('p', {}, '凭证过期后，在 SSH 终端重新生成'),
                E('code', {}, '/etc/init.d/ufi-gate token'),
                E('p', {}, '启用认证前请关闭流量分载，保留 USB 管理连接。需要紧急停用时执行'),
                E('code', {}, '/usr/sbin/ufi-gate-recover')
            ])
        ]);
    },
    handleSaveApply: null, handleSave: null, handleReset: null
});
