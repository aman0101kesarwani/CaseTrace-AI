import React, { useEffect } from "react";

import { Button } from "../atoms/button";

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../atoms/dialog";

import { Input } from "@/atoms/input";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/atoms/dropdown-menu";

import { MODAL_TYPE, USER_ROLE } from "@/enums";
import { InitialUserState } from "@/types";
import { toast } from "@/hooks/use-toast";
import { format } from "date-fns";
import { api } from "@/services/api";
import { useAppDispatch, useAppSelector } from "@/store/store";
import { fetchUsersData } from "@/store/user-slice";

type IProps = {
  isOpen: boolean;
  data?: InitialUserState;
  type?: MODAL_TYPE;
  onClose: () => void;
};

export const AddUserModal = ({
  isOpen,
  data,
  type,
  onClose,
}: IProps) => {
  const isAdmin = useAppSelector(
    (state) => state.usersState.loggedInUser?.role === USER_ROLE.ADMIN
  );

  const initialState: InitialUserState & {
    password: string;
  } = {
    id: "",
    name: "",
    email: "",
    role: USER_ROLE.USER,
    company: "",
    password: "",
  };

  const dispatch = useAppDispatch();

  const [formData, setFormData] = React.useState(initialState);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const submittingRef = React.useRef(false);

  useEffect(() => {
    if (data) {
      setFormData({
        ...initialState,
        id: data.id,
        name: data.name,
        email: data.email,
        role: data.role,
        company: data.company,
      });
    }
  }, [data]);

  const handleInputChange = (
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const { name, value } = e.target;

    setFormData({
      ...formData,
      [name]: value,
    });
  };

  const handleRoleChange = (role: string) => {
    if (role !== USER_ROLE.ADMIN && role !== USER_ROLE.USER) {
      return;
    }

    setFormData({
      ...formData,
      role,
    });
  };

  const handleSubmit = async () => {
    if (!isAdmin || submittingRef.current) {
      return;
    }

    const role = formData.role;

    if (role !== USER_ROLE.ADMIN && role !== USER_ROLE.USER) {
      toast({
        variant: "destructive",
        title: "Invalid user role.",
      });
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);

    try {
      await api.createUser({
        name: formData.name,
        email: formData.email,
        password: formData.password,
        role,
        company: formData.company.trim() || undefined,
      });

      onClose();
      setFormData(initialState);

      // Refresh separately so a listing failure cannot
      // incorrectly report that account creation failed.
      void dispatch(fetchUsersData());

      toast({
        title: "New user added successfully.",
        description: format(
          new Date(),
          "EEEE, MMMM do, yyyy 'at' h:mm a"
        ),
        duration: 1500,
      });
    } catch (error) {
      console.error("Error adding user:", error);

      toast({
        title: "Unable to add user.",
        description:
          error instanceof Error
            ? error.message
            : "Something went wrong.",
        duration: 3000,
      });
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  if (!isAdmin || type === MODAL_TYPE.EDIT) {
    return null;
  }

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && !submittingRef.current) {
          onClose();
          setFormData(initialState);
        }
      }}
    >
      <DialogContent className="sm:max-w-md xl:max-w-fit">
        <DialogHeader>
          <DialogTitle>
            Add User
          </DialogTitle>

          <DialogDescription>
            Create new user profiles by entering their details
            and assigning system access.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col w-full gap-2">
          <div className="flex items-center w-full gap-3">
            <Input
              placeholder="User Name"
              name="name"
              type="text"
              value={formData.name}
              onChange={handleInputChange}
            />

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline">
                  {formData.role}
                </Button>
              </DropdownMenuTrigger>

              <DropdownMenuContent className="w-56">
                <DropdownMenuLabel>
                  User role
                </DropdownMenuLabel>

                <DropdownMenuSeparator />

                <DropdownMenuRadioGroup
                  value={formData.role}
                  onValueChange={handleRoleChange}
                >
                  <DropdownMenuRadioItem value={USER_ROLE.USER}>
                    {USER_ROLE.USER}
                  </DropdownMenuRadioItem>

                  <DropdownMenuRadioItem value={USER_ROLE.ADMIN}>
                    {USER_ROLE.ADMIN}
                  </DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          <div className="flex items-center w-full gap-3">
            <Input
              placeholder="User Email"
              name="email"
              type="email"
              value={formData.email}
              onChange={handleInputChange}
            />

            <Input
              placeholder="Company / Organization (optional)"
              aria-label="Company or organization"
              name="company"
              type="text"
              value={formData.company}
              onChange={handleInputChange}
              maxLength={255}
              disabled={isSubmitting}
            />
          </div>

          <Input
            placeholder="Password"
            name="password"
            type="password"
            value={formData.password}
            onChange={handleInputChange}
            autoComplete="new-password"
          />
        </div>

        <DialogFooter className="sm:justify-start">
          <Button
            type="button"
            variant="default"
            className="ml-auto bg-blue-800 hover:bg-blue-700"
            onClick={handleSubmit}
            disabled={isSubmitting}
          >
            {isSubmitting ? "Adding..." : "Add"}
          </Button>

          <DialogClose asChild>
            <Button
              type="button"
              variant="secondary"
              disabled={isSubmitting}
              onClick={() => {
                if (!submittingRef.current) {
                  onClose();
                  setFormData(initialState);
                }
              }}
            >
              Close
            </Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};