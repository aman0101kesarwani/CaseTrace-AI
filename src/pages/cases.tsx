import { useEffect } from "react";
import { CasesTemplate } from "@/templates";
import { useAppDispatch } from "@/store/store";
import { fetchCasesData } from "@/store/case-slice";

export const Cases = () => {
  const dispatch = useAppDispatch();

  useEffect(() => {
    const request = dispatch(fetchCasesData());

    return () => {
      request.abort();
    };
  }, [dispatch]);

  return <CasesTemplate />;
};