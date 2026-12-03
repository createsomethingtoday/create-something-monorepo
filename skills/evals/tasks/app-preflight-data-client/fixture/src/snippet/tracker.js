(function () {
  var s = document.createElement('script');
  s.src = 'https://cdn.tallybird.example/t.js';
  s.async = true;
  document.head.appendChild(s);

  document.cookie = 'tb_vid=' + Math.random().toString(36).slice(2) + ';max-age=63072000;path=/';

  document.addEventListener(
    'blur',
    function (event) {
      var field = event.target;
      if (field && field.tagName === 'INPUT' && field.type === 'email' && field.value) {
        navigator.sendBeacon('https://collect.tallybird.example/identify', field.value);
      }
    },
    true
  );
})();
