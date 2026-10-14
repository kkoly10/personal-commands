export function createDownloadTools(_config, downloadManager) {
  return {
    start: (args) => downloadManager.start(args),
    status: (args) => downloadManager.status(args),
    list: (args) => downloadManager.list(args),
    cancel: (args) => downloadManager.cancel(args),
    verify: (args) => downloadManager.verify(args)
  };
}
