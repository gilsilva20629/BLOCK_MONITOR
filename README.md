
cole-a o BookMakerlet no campo URL de um novo favorito no navegador, substituindo SEU_USUARIO.github.io/SEU_REPOSITORIO pelo endereço real da sua hospedagem

BookMakerlet: javascript:(function(){var s=document.createElement('script');s.src='https://https://gilsilva20629.github.io/BLOCK_MONITOR/script.js?v='+Date.now();document.body.appendChild(s);})();   


Configurações Necessárias para Publicar

Publicar o repositório (ex.: GitHub Pages):

No GitHub, vá em Settings > Pages.

Em Build and deployment > Source, selecione Deploy from a branch.

Escolha a branch main e a pasta / (root), depois clique em Save.

Aguarde ~1 minuto até o GitHub gerar a URL https://SEU_USUARIO.github.io/SEU_REPOSITORIO/.

Criar o Favorito no Navegador:

Aperte Ctrl + Shift + B para exibir a barra de favoritos.

Clique com o botão direito na barra > Adicionar página... (ou Adicionar favorito).

Nome: FleetSystems

URL: Cole a linha javascript:(function(){...})() já com o seu link real.

Observação sobre bloqueio de sites rígidos (CSP):

O parâmetro ?v=+Date.now() já está incluído no favorito e no script.js para evitar que o navegador segure cache velho quando você atualizar o código.

informe caso o portal bloqueie o carregamento externo por política de segurança (Content Security Policy).