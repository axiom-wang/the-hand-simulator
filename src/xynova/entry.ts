if (new URLSearchParams(location.search).has('studio')) {
  void import('./studio');
} else {
  void import('./viewer');
}
