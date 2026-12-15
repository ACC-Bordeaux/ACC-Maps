<script lang="ts">
  import MemberTabsLayout from '../../lib/MemberTabsLayout.svelte';
  let { data, children } = $props();
</script>

<MemberTabsLayout user={data.user}>{@render children()}</MemberTabsLayout>
