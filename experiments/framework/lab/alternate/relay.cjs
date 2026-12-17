require('electron').ipcRenderer.once('port',e=>window.postMessage('port','*',e.ports))
