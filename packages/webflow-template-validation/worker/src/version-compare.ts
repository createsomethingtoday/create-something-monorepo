/** -1, 0 or 1 for two x.y.z versions. Null when either is not x.y.z. */
export function compareVersions(a: string, b: string): number | null {
	const parse = (value: string) => {
		const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(value);
		return match ? match.slice(1).map(Number) : null;
	};
	const left = parse(a);
	const right = parse(b);
	if (!left || !right) return null;
	for (let i = 0; i < 3; i += 1) {
		if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
	}
	return 0;
}
