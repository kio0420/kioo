interface ZhuyinRubyProps {
  text: string;
  zhuyinSeq: readonly string[];
  showRuby: boolean;
}

/** Optional ruby annotation displaying reconstructed Zhuyin above each character. */
export function ZhuyinRuby({ text, zhuyinSeq, showRuby }: ZhuyinRubyProps) {
  if (!showRuby || zhuyinSeq.length === 0) {
    return <>{text}</>;
  }

  const chars = [...text];
  if (chars.length !== zhuyinSeq.length) {
    return (
      <ruby className="zhuyin-ruby">
        {text}
        <rt>{zhuyinSeq.join(' ')}</rt>
      </ruby>
    );
  }

  return (
    <>
      {chars.map((ch, idx) => (
        <ruby className="zhuyin-ruby" key={idx}>
          {ch}
          <rt>{zhuyinSeq[idx]}</rt>
        </ruby>
      ))}
    </>
  );
}
