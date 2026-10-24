// Boot watchdog: if the app has not rendered within 6 seconds (module
// blocked by a browser extension, network failure, script error before
// React mounts…), show actionable guidance instead of a blank page.
//
// A file rather than an inline script, and built with DOM calls rather than
// markup with style attributes: the Content-Security-Policy allows neither
// (src/csp.ts). A plain script that index.html loads before the app's
// module, so it is watching before the module can fail.
(function () {
  var blocked = [];
  window.addEventListener(
    "error",
    function (event) {
      var el = event.target;
      if (el && el.tagName === "SCRIPT" && el.src) blocked.push(el.src);
    },
    true,
  );

  function el(tag, style, children) {
    var node = document.createElement(tag);
    for (var key in style) node.style[key] = style[key];
    for (var i = 0; i < children.length; i++) {
      var child = children[i];
      node.appendChild(typeof child === "string" ? document.createTextNode(child) : child);
    }
    return node;
  }

  setTimeout(function () {
    var root = document.getElementById("root");
    if (!root || root.childElementCount > 0) return; // app is up
    var items = [
      el("li", {}, [
        "광고 차단 확장 프로그램(uBlock, AdGuard 등)을 이 사이트에서 ",
        el("b", {}, ["끄고"]),
        " 새로고침",
      ]),
    ];
    // Only on a dev/preview server (it has a port): the deployed portal is https.
    if (location.port) {
      items.push(
        el("li", {}, [
          "주소창이 ",
          el("b", {}, ["http://"]),
          " 로 시작하는지 확인 (https 자동 전환 시 개발 서버에 연결되지 않습니다)",
        ]),
      );
    }
    items.push(el("li", {}, ["개발자 도구(F12) → Console/Network 탭에서 빨간 오류 확인"]));
    var body = [
      el("h1", { fontSize: "20px" }, ["관리자 페이지를 불러오지 못했어요"]),
      el("p", {}, ["스크립트가 차단되었거나 로드에 실패했습니다. 다음을 확인해 주세요."]),
      el("ul", {}, items),
    ];
    if (blocked.length) {
      var failed = ["로드 실패: "];
      for (var i = 0; i < blocked.length; i++) {
        if (i > 0) failed.push(el("br", {}, []));
        failed.push(blocked[i]);
      }
      body.push(el("p", { color: "#b91c1c", fontSize: "13px" }, failed));
    }
    root.appendChild(
      el(
        "div",
        { maxWidth: "520px", margin: "80px auto", padding: "32px", fontFamily: "sans-serif", lineHeight: "1.7" },
        body,
      ),
    );
  }, 6000);
})();
