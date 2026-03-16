# 运行前请先安装依赖：
# 1. Python 包：pip install fonttools brotli
# 2. 系统命令：curl（macOS / Linux 通常已自带）

from __future__ import annotations

import argparse
import subprocess
import sys
from pathlib import Path

from fontTools.ttLib import TTFont

DEFAULT_FONT_NAME = 'ChangFangSong'
DEFAULT_FONT_URL = 'https://files.zixel.cn/fonts/ChangFangSong.ttf'
DEFAULT_DESCENT_FRACTION = 0.20
DEFAULT_SCRIPT_DIR = Path(__file__).resolve().parent
DEFAULT_OUTPUT_DIR = DEFAULT_SCRIPT_DIR

def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description='下载长仿宋字体，修正 baseline，并输出修复后的 TTF / WOFF2。'
    )
    parser.add_argument('--url', default=DEFAULT_FONT_URL, help='字体下载地址')
    parser.add_argument('--font-name', default=DEFAULT_FONT_NAME, help='输出字体名称（不含扩展名）')
    parser.add_argument(
        '--output-dir',
        type=Path,
        default=DEFAULT_OUTPUT_DIR,
        help='修复后字体输出目录，默认保存到当前脚本所在目录',
    )
    parser.add_argument(
        '--download-path',
        type=Path,
        help='原始字体保存路径，默认保存为当前脚本目录下的 <font-name>_origin.ttf；若文件已存在则直接复用',
    )
    parser.add_argument(
        '--descent-fraction',
        type=float,
        default=DEFAULT_DESCENT_FRACTION,
        help='目标 descent 占总高度的比例，默认 0.20',
    )
    return parser.parse_args()

def resolve_paths(args: argparse.Namespace) -> tuple[Path, Path, Path]:
    output_dir = args.output_dir.expanduser().resolve()
    output_dir.mkdir(parents=True, exist_ok=True)

    download_path = args.download_path
    if download_path is None:
        download_path = DEFAULT_SCRIPT_DIR / f'{args.font_name}_origin.ttf'
    else:
        download_path = download_path.expanduser().resolve()

    download_path.parent.mkdir(parents=True, exist_ok=True)

    fixed_ttf_path = output_dir / f'{args.font_name}.ttf'
    fixed_woff2_path = output_dir / f'{args.font_name}.woff2'
    return download_path, fixed_ttf_path, fixed_woff2_path

def ensure_source_font(url: str, output_path: Path) -> None:
    if output_path.exists():
        print(f'检测到本地原始字体，跳过下载: {output_path}')
        return

    print(f'未找到本地原始字体，开始下载: {url}')
    try:
        subprocess.run(
            ['curl', '-fL', '--silent', '--show-error', '-o', str(output_path), url],
            check=True,
        )
    except FileNotFoundError as error:
        raise RuntimeError('未找到 curl，请先安装 curl 后再执行脚本。') from error
    except subprocess.CalledProcessError as error:
        raise RuntimeError(f'字体下载失败，curl 退出码: {error.returncode}') from error

    print(f'下载完成: {output_path}')

def adapt_font(source_ttf_path: Path, fixed_ttf_path: Path, descent_fraction: float) -> dict[str, int | float]:
    if not 0 < descent_fraction < 1:
        raise ValueError('--descent-fraction 必须大于 0 且小于 1。')

    font = TTFont(str(source_ttf_path))
    try:
        hhea = font['hhea']
        os2 = font['OS/2']
        head = font['head']
        glyf = font['glyf']

        current_ascent = hhea.ascent
        current_descent = abs(hhea.descent)
        total = current_ascent + current_descent

        target_descent = round(total * descent_fraction)
        shift = target_descent - current_descent
        new_ascent = current_ascent - shift
        new_descent = target_descent

        print(
            '原始 metrics: '
            f'ascent={current_ascent}, descent={current_descent}, total={total}, '
            f'fraction={current_descent / total:.4f}'
        )
        print(
            '目标 metrics: '
            f'ascent={new_ascent}, descent={new_descent}, total={new_ascent + new_descent}, '
            f'fraction={new_descent / (new_ascent + new_descent):.4f}'
        )
        print(f'字形整体下移: {shift} font units')

        hhea.ascent = new_ascent
        hhea.descent = -new_descent

        os2.sTypoAscender = new_ascent
        os2.sTypoDescender = -new_descent
        os2.usWinAscent = new_ascent
        os2.usWinDescent = new_descent

        shifted = 0
        skipped = 0
        for glyph_name in glyf.keys():
            glyph = glyf[glyph_name]

            if glyph.numberOfContours == 0:
                skipped += 1
                continue

            if glyph.isComposite():
                for component in glyph.components:
                    _, _, _, _, _, y_off = component.getComponentInfo()
                    component.y = y_off - shift
            elif glyph.numberOfContours > 0:
                coords = glyph.coordinates
                glyph.coordinates = type(coords)([(x, y - shift) for x, y in coords])

            glyph.recalcBounds(glyf)
            shifted += 1

        head.yMin -= shift
        head.yMax -= shift

        print(f'字形处理完成: {shifted} 个已偏移, {skipped} 个空字形跳过')
        font.save(str(fixed_ttf_path))
    finally:
        font.close()

    verify_font(fixed_ttf_path)
    return {
        'shift': shift,
        'original_ascent': current_ascent,
        'original_descent': current_descent,
        'new_ascent': new_ascent,
        'new_descent': new_descent,
    }

def verify_font(font_path: Path) -> None:
    font = TTFont(str(font_path))
    try:
        hhea = font['hhea']
        os2 = font['OS/2']
        total = hhea.ascent + abs(hhea.descent)
        print('修复后验证:')
        print(f'  hhea: ascent={hhea.ascent}, descent={hhea.descent}, fraction={abs(hhea.descent) / total:.4f}')
        print(f'  OS/2: sTypoAsc={os2.sTypoAscender}, sTypoDesc={os2.sTypoDescender}')
        print(f'  Win:  ascent={os2.usWinAscent}, descent={os2.usWinDescent}')
    finally:
        font.close()

def convert_to_woff2(source_ttf_path: Path, target_woff2_path: Path) -> None:
    print(f'开始转换 WOFF2: {target_woff2_path}')
    font = TTFont(str(source_ttf_path))
    try:
        font.flavor = 'woff2'
        font.save(str(target_woff2_path))
    except Exception as error:
        raise RuntimeError('WOFF2 转换失败，请确认已安装 brotli 依赖。') from error
    finally:
        font.close()

def print_file_sizes(ttf_path: Path, woff2_path: Path) -> None:
    ttf_size = ttf_path.stat().st_size
    woff2_size = woff2_path.stat().st_size
    print(f'TTF:   {ttf_size:>10} bytes')
    print(f'WOFF2: {woff2_size:>10} bytes ({woff2_size / ttf_size * 100:.1f}%)')

def main() -> int:
    args = parse_args()
    download_path, fixed_ttf_path, fixed_woff2_path = resolve_paths(args)

    try:
        ensure_source_font(args.url, download_path)
        adapt_font(download_path, fixed_ttf_path, args.descent_fraction)
        convert_to_woff2(fixed_ttf_path, fixed_woff2_path)
        print_file_sizes(fixed_ttf_path, fixed_woff2_path)
    except Exception as error:
        print(f'处理失败: {error}', file=sys.stderr)
        return 1

    print('\n文件已生成:')
    print(f'  原始下载字体: {download_path}')
    print(f'  修复后 TTF:   {fixed_ttf_path}')
    print(f'  修复后 WOFF2: {fixed_woff2_path}')
    return 0

if __name__ == '__main__':
    raise SystemExit(main())
