(function () {
  // Evita abrir duas janelas iguais se clicar no favorito duas vezes
  if (document.getElementById("fs-overlay-backdrop")) {
    return;
  }

  // Descobre automaticamente o endereço onde o script.js está hospedado
  const currentScript = document.currentScript;
  const baseUrl = currentScript
    ? currentScript.src.substring(0, currentScript.src.lastIndexOf("/") + 1)
    : "";

  // Injeta o style.css na página atual (caso ainda não tenha sido injetado)
  if (!document.getElementById("fs-overlay-style")) {
    const link = document.createElement("link");
    link.id = "fs-overlay-style";
    link.rel = "stylesheet";
    link.href = baseUrl + "style.css?v=" + Date.now();
    document.head.appendChild(link);
  }

  // Cria o fundo escuro e a janela
  const backdrop = document.createElement("div");
  backdrop.id = "fs-overlay-backdrop";

  backdrop.innerHTML = `
    <div id="fs-overlay-modal">
      <div id="fs-header">
        <span id="fs-logo">FleetSystems</span>
        <button id="fs-close-btn" title="Fechar">&times;</button>
      </div>

      <div id="fs-content">
        <h1>Block Monitor V0.1</h1>
      </div>

      <div id="fs-footer">
        <div>&lt;/&gt; Developed By Gilberto Oliveira</div>
        <div>LNR-04</div>
      </div>
    </div>
  `;

  document.body.appendChild(backdrop);

  // Fecha ao clicar no "X" ou fora da janela
  document.getElementById("fs-close-btn").addEventListener("click", () => {
    backdrop.remove();
  });

  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) {
      backdrop.remove();
    }
  });
})();