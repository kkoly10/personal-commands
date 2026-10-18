export function createDownloadTools(_config, downloadManager) {
  return {
    start: (args,context) => downloadManager.start(args,context),
    status: (args) => downloadManager.status(args),
    list: (args) => downloadManager.list(args),
    cancel: (args) => downloadManager.cancel(args),
    verify: (args) => downloadManager.verify(args)
  };
}
