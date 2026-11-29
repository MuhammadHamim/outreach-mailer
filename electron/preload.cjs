const { contextBridge, ipcRenderer } = require('electron');
const call = (name) => (...a) => ipcRenderer.invoke(`desktop:${name}`, ...a);
contextBridge.exposeInMainWorld('desktop', {
  platform: process.platform, setTitleBar: call('setTitleBar'),
  info: call('info'), chooseDataDir: call('chooseDataDir'), openDataDir: call('openDataDir'),
  chooseBackupDir: call('chooseBackupDir'), openBackupDir: call('openBackupDir'), backupNow: call('backupNow'), restore: call('restore'), openResumeDir: call('openResumeDir'), printPdf: call('printPdf'),
});
