/** 記下產生過的 Blob URL，重新載入、重新切割或卸載時一次釋放。 */
export class UrlBag {
  private urls: string[] = [];

  create(bytes: Uint8Array, type: string): string {
    const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }));
    this.urls.push(url);
    return url;
  }

  revokeAll(): void {
    for (const url of this.urls) URL.revokeObjectURL(url);
    this.urls = [];
  }

  get size(): number {
    return this.urls.length;
  }
}
