{%- set av_uri = theme.vendors.leancloud_storage or next_vendors('valine/av-min.js') %}
{%- set valine_uri = theme.vendors.valine or next_vendors('valine/Valine.min.js') %}

<script>
NexT.utils.loadComments(document.querySelector('#valine-comments'), () => {
  var GUEST = ['nick', 'mail', 'link'];
  var guest = '{{ theme.valine.guest_info }}';
  guest = guest.split(',').filter(item => {
    return GUEST.includes(item);
  });
  var appId = '{{ theme.valine.appid }}';
  var appKey = '{{ theme.valine.appkey }}';
  var serverURLs = '{{ theme.valine.serverURLs }}';
  if (!serverURLs) {
    // 与 Valine 内置的默认 API 域名逻辑保持一致
    switch (appId.slice(-9)) {
      case '-9Nh9j0Va':
        serverURLs = 'https://tab.leancloud.cn';
        break;
      case '-MdYXbMMI':
        serverURLs = 'https://us.leancloud.cn';
        break;
      default:
        serverURLs = 'https://leancloud.cn';
    }
  }
  // 本地加载 LeanCloud SDK 并先初始化，Valine 检测到 AV 已就绪就不会再去 jsdelivr 拉取
  NexT.utils.getScript('{{ av_uri }}', () => {
    if (!AV.applicationId) {
      AV.init({ appId: appId, appKey: appKey, serverURLs: serverURLs });
    }
    NexT.utils.getScript('{{ valine_uri }}', () => {
      new Valine({
        el         : '#valine-comments',
        verify     : {{ theme.valine.verify }},
        notify     : {{ theme.valine.notify }},
        appId      : appId,
        appKey     : appKey,
        placeholder: {{ theme.valine.placeholder | json }},
        avatar     : '{{ theme.valine.avatar }}',
        meta       : guest,
        pageSize   : '{{ theme.valine.pageSize }}' || 10,
        visitor    : {{ theme.valine.visitor }},
        lang       : '{{ theme.valine.language }}' || 'zh-cn',
        path       : location.pathname,
        recordIP   : {{ theme.valine.recordIP }},
        serverURLs : serverURLs
      });
    }, window.Valine);
  }, window.AV);
});
</script>
